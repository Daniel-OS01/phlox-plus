import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Box, Button, Heading, VStack, Text, Flex, Spinner, Icon } from "@chakra-ui/react";
import { LuServer } from "react-icons/lu";
import { pollSerially } from "../../utils/pollSerially";
import { settingsApi } from "../../utils/api/settingsApi";
import { isTauri } from "../../utils/helpers/apiConfig";
import { isMacOS } from "../../utils/helpers/platform";

const LOADING_MESSAGES = [
  "setup.serverStartup.loading1",
  "setup.serverStartup.loading2",
  "setup.serverStartup.loading3",
  "setup.serverStartup.loading4",
  "setup.serverStartup.loading5",
  "setup.serverStartup.loading6",
  "setup.serverStartup.loading7",
  "setup.serverStartup.loading8",
  "setup.serverStartup.loading9",
  "setup.serverStartup.loading10",
  "setup.serverStartup.loading11",
  "setup.serverStartup.loading12",
  "setup.serverStartup.loading13",
  "setup.serverStartup.loading14",
  "setup.serverStartup.loading15",
];

const POLL_INTERVAL = 2000; // ms - increased to reduce CPU load
const TIMEOUT = 60000; // 60 seconds - increased for slower systems

const ServerStartupLoader = ({ onReady, onError, onBack }) => {

  const { t } = useTranslation();
  const [messageIndex, setMessageIndex] = useState(0);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [shouldPoll, setShouldPoll] = useState(true);

  // Store callbacks and state in refs to avoid dependency issues
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
  }, [onReady, onError]);

  useEffect(() => {
    if (!shouldPoll) return;
    const progress = setInterval(() => {
      setElapsed((prev) => prev + POLL_INTERVAL);
      setMessageIndex((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, POLL_INTERVAL);

    const stop = pollSerially({
      request: settingsApi.fetchServerStatus,
      interval: POLL_INTERVAL,
      timeout: 5000,
      onResponse: () => {
        clearTimeout(deadline);
        setShouldPoll(false);
        onReadyRef.current();
        return "stop";
      },
      onFailure: () => console.debug("startup_probe_not_ready"),
    });
    const deadline = setTimeout(() => {
      stop();
      setShouldPoll(false);
      setIsTimedOut(true);
      onErrorRef.current(new Error(t("setup.serverStartup.timeout")));
    }, TIMEOUT);

    return () => {
      stop();
      clearInterval(progress);
      clearTimeout(deadline);
    };
  }, [shouldPoll, t]);

  const handleRetry = () => {
    setIsTimedOut(false);
    setElapsed(0);
    setShouldPoll(true);
  };

  if (isTimedOut) {
    return (
      <Flex
        align="center"
        justify="center"
        minH="100dvh"
        className="splash-bg"
        px={4}
        py={8}
        position="relative"
      >
        {/* macOS overlay titlebar drag region */}
        {isTauri() && isMacOS() && (
          <Box
            data-tauri-drag-region
            height="25px"
            position="fixed"
            top="0"
            left="0"
            right="0"
            zIndex="1000"
          />
        )}
        <Box
          className="anim-fade-slide-up splash-panel"
          p={8}
          w="100%"
          maxW="450px"
          textAlign="center"
        >
          <VStack gap={6}>
            <Icon boxSize={12} color="folio.danger" asChild><LuServer strokeWidth={1.6} /></Icon>
            <Heading
              as="h1"
              color="folio.ink"
              css={{
                fontSize: "1.5rem",
                fontWeight: "700"
              }}
            >
              {t("setup.serverStartup.takingLong")}
            </Heading>
            <Text color="folio.muted">
              {t("setup.serverStartup.takingLongDesc")}
            </Text>
            <Text color="folio.muted" fontSize="sm">
              {t("setup.serverStartup.waited", {
                seconds: Math.floor(elapsed / 1000),
              })}
            </Text>
            <Button
              onClick={handleRetry}
              size="lg"
              variant="folioPrimary"
            >
              {t("setup.serverStartup.tryAgain")}
            </Button>
            {onBack && <Button onClick={onBack} variant="folioSecondary">
              {t("encryption.unlock")}
            </Button>}
          </VStack>
        </Box>
      </Flex>
    );
  }

  return (
    <Flex
      align="center"
      justify="center"
      minH="100dvh"
      className="splash-bg"
      px={4}
      py={8}
      position="relative"
    >
      {/* macOS overlay titlebar drag region */}
      {isTauri() && isMacOS() && (
        <Box
          data-tauri-drag-region
          height="25px"
          position="fixed"
          top="0"
          left="0"
          right="0"
          zIndex="1000"
        />
      )}
      <Box
        className="anim-fade-slide-up splash-panel"
        p={8}
        w="100%"
        maxW="450px"
        textAlign="center"
      >
        <VStack gap={6}>
          <Spinner
            size="xl"
            color="folio.accent"
            borderWidth="4px"
            animationDuration="0.8s"
          />
          <Heading
            as="h1"
            color="folio.ink"
            css={{
              fontSize: "1.5rem",
              fontWeight: "700"
            }}
          >
            {t("setup.serverStartup.starting")}
          </Heading>
          <Text
            color="folio.muted"
            fontSize="lg"
            minH="2rem"
            key={messageIndex}
            className="anim-fade-slide-up"
            css={{ animationDuration: "0.3s" }}
          >
            {t(LOADING_MESSAGES[messageIndex])}
          </Text>
        </VStack>
        </Box>
      </Flex>
  );
};

export default ServerStartupLoader;
