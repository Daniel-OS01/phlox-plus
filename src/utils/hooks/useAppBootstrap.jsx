import { useEffect, useState } from "react";
import { Box, Button, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { toaster } from "@/components/ui/toaster";
import { invoke } from "@tauri-apps/api/core";
import SplashScreen from "../../components/common/SplashScreen";
import EncryptionSetup from "../../components/setup/EncryptionSetup";
import EncryptionUnlock from "../../components/setup/EncryptionUnlock";
import ServerStartupLoader from "../../components/setup/ServerStartupLoader";
import { serverReady } from "../localTimings";
import { settingsApi } from "../api/settingsApi";
import { isTauri } from "../../utils/helpers/apiConfig";
import {
    isForceSplashEnabled,
    setEmbeddingReady,
} from "../../utils/helpers/featureFlags";
import { encryptionApi } from "../../utils/api/encryptionApi";
import { localModelApi } from "../../utils/api/localModelApi";

export const useAppBootstrap = () => {
    const { t } = useTranslation();
    const [phase, setPhase] = useState(() => isTauri() ? "encryption" : "settings");

    useEffect(() => {
        if (phase !== "settings" && phase !== "encryption") return;
        let active = true;
        let timer;
        const advance = (next) => {
            if (active) setPhase(next);
        };

        const checkSettings = async (attempt) => {
            if (isForceSplashEnabled()) {
                advance("splash");
                return;
            }
            try {
                const settings = await settingsApi.fetchUserSettings();
                const completed = settings?.has_completed_splash_screen;
                if (typeof completed !== "boolean") {
                    advance("settingsError");
                    return;
                }
                // A missing settings row also returns false. Require explicit intent.
                advance(completed ? "ready" : "resume");
            } catch (error) {
                const transient = error instanceof TypeError ||
                    error?.name === "TimeoutError" || [429, 503].includes(error?.status);
                console.warn("bootstrap_settings_failed", { attempt, status: error?.status });
                if (active && transient && attempt < 3) {
                    timer = setTimeout(() => checkSettings(attempt + 1), 1000 * 2 ** (attempt - 1));
                } else {
                    advance("settingsError");
                }
            }
        };

        const checkEncryption = async () => {
            try {
                const status = await encryptionApi.getStatus();
                if (!active) return;
                if (typeof status?.has_database !== "boolean" ||
                    status.has_setup !== status.has_database || status.has_keychain !== false) {
                    advance("encryptionError");
                    return;
                }
                if (!status.has_database) {
                    advance("setup");
                    return;
                }
                // Unlock retries the idempotent start before submitting a passphrase.
                try {
                    await invoke("start_server_command");
                } catch {
                    console.warn("bootstrap_warm_start_failed");
                }
                advance("unlock");
            } catch {
                advance("encryptionError");
            }
        };

        if (phase === "encryption") void checkEncryption();
        else void checkSettings(1);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [phase]);

    const handleServerReady = () => {
        serverReady();
        setPhase("settings");
        localModelApi.fetchEmbeddingStatus()
            .then((res) => setEmbeddingReady(Boolean(res?.downloaded)))
            .catch(() => console.warn("bootstrap_embedding_status_failed"));
    };

    const handleServerError = () => {
        toaster.create({
            title: t("bootstrap.toast.serverError"),
            description: t("bootstrap.toast.serverStartFailed"),
            type: "error",
            duration: 5000,
        });
    };

    const renderGate = () => {
        switch (phase) {
            case "encryption":
            case "settings":
                return <Box className="splash-bg" w="100vw" h="100dvh" />;
            case "setup":
                return <EncryptionSetup onComplete={() => setPhase("server")} />;
            case "unlock":
                return <EncryptionUnlock onComplete={() => setPhase("server")} />;
            case "server":
                return <ServerStartupLoader onReady={handleServerReady} onError={handleServerError} onBack={() => setPhase("unlock")} />;
            case "encryptionError":
            case "settingsError":
                return (
                    <Box p={8} role="alert">
                        <Text>{phase === "encryptionError"
                            ? t("bootstrap.statusFailed", "Could not check the encrypted database.")
                            : t("api.settings.fetchUserSettingsFailed")}</Text>
                        <Button onClick={() => setPhase(phase === "encryptionError" ? "encryption" : "settings")}>
                            {t("bootstrap.retry", "Retry")}
                        </Button>
                    </Box>
                );
            case "resume":
                return (
                    <Box p={8}>
                        <Text>{t("bootstrap.incomplete", "Setup is incomplete or settings are missing.")}</Text>
                        <Button onClick={() => setPhase("splash")}>{t("bootstrap.resume", "Resume setup")}</Button>
                        <Button onClick={() => setPhase("settings")}>{t("bootstrap.retry", "Retry")}</Button>
                    </Box>
                );
            case "splash":
                return <SplashScreen onComplete={() => setPhase("ready")} />;
            case "ready":
                return null;
            default:
                throw new Error(`Unhandled case: ${phase}`);
        }
    };

    return { isInitializing: phase !== "ready", gate: renderGate() };
};
