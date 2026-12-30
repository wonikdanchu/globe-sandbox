"use client";

import { useEffect, useRef, useState } from "react";
import { filterDummyDots, generateDummyDots, type DummyActivityDot } from "@/lib/dummyActivityDots";
import { createDummyDotsLayer, type DummyDotsLayer, type DummyLayerContext } from "@/lib/dummyDotsLayer";
import type { ActivityType } from "@/lib/supabase/profile";

export type DummyLayerHost = { getLayerContext?: () => DummyLayerContext | null };

export default function DummyActivityLayer({ host, activity }: { host: DummyLayerHost; activity: ActivityType | "hidden" }) {
  const [ready, setReady] = useState(false);
  const layerRef = useRef<{ layer: DummyDotsLayer; dots: DummyActivityDot[] } | null>(null);

  useEffect(() => {
    // The globe loads asynchronously, so wait until its scene exists.
    const timer = window.setInterval(() => {
      const context = host.getLayerContext?.();
      if (!context) return;
      window.clearInterval(timer);
      const dots = generateDummyDots(context.nodes);
      if (!dots.length) return;
      layerRef.current = { layer: createDummyDotsLayer(context), dots };
      setReady(true);
    }, 200);
    return () => {
      window.clearInterval(timer);
      layerRef.current?.layer.dispose();
      layerRef.current = null;
    };
  }, [host]);

  useEffect(() => {
    const current = layerRef.current;
    if (ready && current) current.layer.setDots(filterDummyDots(current.dots, activity));
  }, [ready, activity]);

  return null;
}
