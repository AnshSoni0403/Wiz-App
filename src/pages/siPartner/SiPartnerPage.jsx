/**
 * SI Partner Workspace (agent "si-partner"). Routes under /si-partner:
 *   /                          projects (or the onboarding wizard until onboarding is complete, unless skipped)
 *   /profile                   onboarding wizard as "Profile & preferences"
 *   /projects/:projectId/:tab? project workspace
 */
import { useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { readPref, writePref } from "../../utils/storage";
import OnboardingWizard from "./OnboardingWizard";
import ProjectList from "./ProjectList";
import ProjectWorkspace from "./ProjectWorkspace";
import "../../styles/si-partner.css";

const SKIP_KEY = "siPartner.onboardingSkipped";

const Home = () => {
    const { wizz } = useAuth();
    const me = wizz?.siPartner;
    const [skipped, setSkipped] = useState(() => Boolean(readPref(SKIP_KEY, false)));
    if (me && !me.onboardingComplete && !skipped) {
        return (
            <OnboardingWizard
                firstRun
                onSkip={() => {
                    writePref(SKIP_KEY, true);
                    setSkipped(true);
                }}
            />
        );
    }
    return <ProjectList />;
};

export default function SiPartnerPage() {
    return (
        <Routes>
            <Route index element={<Home />} />
            <Route path="profile" element={<OnboardingWizard />} />
            <Route path="projects/:projectId/:tab?" element={<ProjectWorkspace />} />
            <Route path="*" element={<Navigate to="/si-partner" replace />} />
        </Routes>
    );
}
