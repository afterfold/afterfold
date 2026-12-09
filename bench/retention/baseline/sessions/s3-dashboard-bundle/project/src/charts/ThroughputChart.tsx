import { useEffect, useRef } from "react";
import { Chart } from "chart.js/auto";

export function ThroughputChart({ series }: { series: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const chart = new Chart(ref.current!, { type: "line", data: { labels: series.map((_, i) => i), datasets: [{ data: series }] } });
    return () => chart.destroy();
  }, [series]);
  return <canvas ref={ref} />;
}
