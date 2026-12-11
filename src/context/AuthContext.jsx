/* eslint-disable react-refresh/only-export-components */
/**
 * Session + Wizz membership state.
 *
 * status:
 *  - "loading"    checking the cookie session
 *  - "anonymous"  no session -> login screen
 *  - "no-access"  signed in, but /wizz/me answered 403 WIZZ_NO_ACCESS
 *  - "error"      the server could not be reached (retry)
 *  - "ready"      signed in Wizz member; `wizz` holds the /wizz/me payload
 *
 * SI partners: an Associate with the "SI Partner" role usually has no WizzMember, so /wizz/me answers 403.
 * Then GET /si-partner/me is tried; when it answers, the app opens with `wizz = { member: null, siPartner }`
 * (only the SI Partner agent). A Wizz member who is also an SI partner gets `wizz.siPartner` added in the
 * background (403/404 there just means "not an SI partner").
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentUser, loginCompany, logoutSession } from "../api/auth.api";
import { getWizzMe } from "../api/wizz.api";
import { getSiPartnerMe } from "../api/siPartner.api";
import { UNAUTHORIZED_EVENT } from "../api/client";
import { ApiError, toApiError } from "../utils/errors";
import { clearPrefs, readPref, writePref } from "../utils/storage";
import { disablePushOnLogout } from "../pwa/push";

const AuthContext = createContext(null);

const SOFT_LOGOUT_KEY = "softLogout";

const ANONYMOUS = { status: "anonymous", user: null, wizz: null, error: null };

/** The app state for an SI partner who is not a Wizz member. */
const partnerOnly = (siPartner) => ({ member: null, branches: [], isOwner: false, siPartner });

/** /si-partner/me, or null when this account is not an SI partner (403/404). Other failures are thrown. */
const loadSiPartner = async () => {
    try {
        return await getSiPartnerMe();
    } catch (err) {
        const e = toApiError(err);
        if ([403, 404].includes(e.status)) return null;
        throw e;
    }
};

export const AuthProvider = ({ children }) => {
    const [state, setState] = useState({ status: "loading", user: null, wizz: null, error: null });
    const runRef = useRef(0);

    /** Loads /auth/me then /wizz/me. `silent` keeps the current screen while loading. */
    const establish = useCallback(async ({ silent = false } = {}) => {
        const run = ++runRef.current;
        if (readPref(SOFT_LOGOUT_KEY, false)) {
            setState(ANONYMOUS);
            return ANONYMOUS.status;
        }
        if (!silent) setState((s) => ({ ...s, status: "loading", error: null }));

        let next;
        let user = null;
        try {
            const res = await getCurrentUser();
            if (!res.data?.isOk || !res.data?.data) throw new ApiError({ kind: "http", status: 401 });
            user = res.data.data;
        } catch (err) {
            const e = toApiError(err);
            next =
                e.kind === "http" && [401, 403, 404].includes(e.status)
                    ? ANONYMOUS
                    : { status: "error", user: null, wizz: null, error: e };
        }

        let isMember = false;
        if (!next) {
            try {
                const wizz = await getWizzMe();
                next = { status: "ready", user, wizz, error: null };
                isMember = true;
            } catch (err) {
                const e = toApiError(err);
                if (e.status === 401) next = ANONYMOUS;
                else if (e.status === 403) {
                    // Not a Wizz member: an SI partner still gets the SI Partner workspace.
                    try {
                        const siPartner = await loadSiPartner();
                        next = siPartner
                            ? { status: "ready", user, wizz: partnerOnly(siPartner), error: null }
                            : { status: "no-access", user, wizz: null, error: e };
                    } catch (partnerErr) {
                        const pe = toApiError(partnerErr);
                        next = pe.status === 401 ? ANONYMOUS : { status: "error", user, wizz: null, error: pe };
                    }
                } else next = { status: "error", user, wizz: null, error: e };
            }
        }

        if (run === runRef.current) setState(next);

        // A Wizz member may also be an SI partner: add the agent once that answers, without holding up the app.
        if (isMember && run === runRef.current) {
            loadSiPartner()
                .then((siPartner) => {
                    if (siPartner && run === runRef.current) {
                        setState((s) => (s.status === "ready" && s.wizz ? { ...s, wizz: { ...s.wizz, siPartner } } : s));
                    }
                })
                .catch(() => {
                    // not reachable now: the member simply doesn't see the SI Partner agent this time
                });
        }
        return next.status;
    }, []);

    useEffect(() => {
        establish();
    }, [establish]);

    // Any 401 from a normal API call means the session expired: back to login.
    useEffect(() => {
        const onUnauthorized = () => {
            runRef.current += 1;
            setState(ANONYMOUS);
        };
        window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
        return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    }, []);

    const login = useCallback(
        async ({ email, password }) => {
            const res = await loginCompany({ email: email.trim(), password });
            if (!res.data?.isOk) {
                throw new ApiError({
                    kind: "http",
                    status: res.status,
                    code: res.data?.code,
                    message: res.data?.message || "Invalid credentials",
                });
            }
            writePref(SOFT_LOGOUT_KEY, null);
            const status = await establish({ silent: true });
            if (status === "anonymous") {
                throw new ApiError({
                    kind: "http",
                    status: 401,
                    message: "Signed in, but the session could not be kept. Please allow cookies for this site and try again.",
                });
            }
        },
        [establish]
    );

    const logout = useCallback(async () => {
        let softLogout = false;
        // This device stops receiving task pushes for this account (needs the session, so first).
        await disablePushOnLogout();
        try {
            await logoutSession();
        } catch (err) {
            // POST /auth/logout ends Admin, Employee and Associate sessions (authMiddleware admits
            // Associates on ADMIN/EMPLOYEE routes). If the server can't be reached or refuses anyway,
            // keep the app signed out on this device until the next login. 401 = session already gone.
            softLogout = toApiError(err).status !== 401;
        }
        clearPrefs(["installDismissedAt"]);
        if (softLogout) writePref(SOFT_LOGOUT_KEY, true);
        runRef.current += 1;
        setState(ANONYMOUS);
    }, []);

    /** Re-reads /wizz/me (e.g. after linking Telegram) without a loading screen. Keeps the SI partner part. */
    const refreshWizz = useCallback(async () => {
        try {
            const fresh = await getWizzMe();
            let merged = fresh;
            setState((s) => {
                merged = s.wizz?.siPartner ? { ...fresh, siPartner: s.wizz.siPartner } : fresh;
                return { ...s, status: "ready", wizz: merged, error: null };
            });
            return merged;
        } catch (err) {
            const e = toApiError(err);
            if (e.status === 401) setState(ANONYMOUS);
            else if (e.status === 403) {
                // SI partner without a WizzMember: stays in the app with only the SI Partner agent.
                const siPartner = await loadSiPartner().catch(() => null);
                if (siPartner) {
                    const wizz = partnerOnly(siPartner);
                    setState((s) => ({ ...s, status: "ready", wizz, error: null }));
                    return wizz;
                }
                setState((s) => ({ ...s, status: "no-access", wizz: null, error: e }));
            }
            throw e;
        }
    }, []);

    /**
     * Re-reads /si-partner/me (after onboarding or a profile change) and stores it in `wizz.siPartner`.
     * `me` may be passed when the caller already has it.
     */
    const refreshSiPartner = useCallback(async (me) => {
        const siPartner = me || (await loadSiPartner());
        setState((s) => {
            if (!s.wizz) return s;
            if (!siPartner) {
                // The SI Partner role was removed: drop the agent (a partner-only user loses access).
                return s.wizz.member || s.wizz.isOwner
                    ? { ...s, wizz: { ...s.wizz, siPartner: null } }
                    : { ...s, status: "no-access", wizz: null };
            }
            return { ...s, wizz: { ...s.wizz, siPartner } };
        });
        return siPartner;
    }, []);

    const value = useMemo(
        () => ({ ...state, login, logout, retry: establish, refreshWizz, refreshSiPartner }),
        [state, login, logout, establish, refreshWizz, refreshSiPartner]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
    return ctx;
};

export default AuthContext;
