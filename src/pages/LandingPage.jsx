// Landing page component - ChatGPT-style chat interface
import { Box } from "@chakra-ui/react";
import DashboardChat from "../components/dashboard/DashboardChat";

const LandingPage = () => {
  // The todo overlay can extend past the hero; AppLayout owns page scrolling.
  return (
    <Box h="calc(100dvh - 60px)" position="relative">
      <DashboardChat />
    </Box>
  );
};

export default LandingPage;
