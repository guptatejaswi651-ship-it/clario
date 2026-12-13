import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { LandingPageFrame } from "../shaders/landing-pages/LandingPageFrame";
import "../shaders/threeui.css";

const CTA_DESTINATIONS = {
  "start-learning": "/get-started",
  "explore-how-it-works": "/get-started#how-it-works",
} as const;

type CtaAction = keyof typeof CTA_DESTINATIONS;

function isCtaAction(value: unknown): value is CtaAction {
  return typeof value === "string" && value in CTA_DESTINATIONS;
}

function HomePage() {
  const mainRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) {
        return;
      }
      const iframe = mainRef.current?.querySelector("iframe");
      if (!iframe || event.source !== iframe.contentWindow) {
        return;
      }
      const data: unknown = event.data;
      if (
        typeof data !== "object" ||
        data === null ||
        !("type" in data) ||
        !("action" in data) ||
        data.type !== "clario:cta" ||
        !isCtaAction(data.action)
      ) {
        return;
      }
      void navigate(CTA_DESTINATIONS[data.action]);
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [navigate]);

  return (
    <main ref={mainRef} className="h-svh w-full">
      <LandingPageFrame
        title="Clario — Understand more. Memorise less."
        sourceUrl="/landing-pages/clario-landing.html"
        style={{ height: "100%" }}
      />
    </main>
  );
}

export default HomePage;
