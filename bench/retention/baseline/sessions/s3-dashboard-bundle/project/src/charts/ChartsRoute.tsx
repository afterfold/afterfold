import { LatencyChart } from "./LatencyChart";
import { ErrorRateChart } from "./ErrorRateChart";
import { ThroughputChart } from "./ThroughputChart";

export default function ChartsRoute() {
  return (
    <main>
      <LatencyChart series={[]} />
      <ErrorRateChart series={[]} />
      <ThroughputChart series={[]} />
    </main>
  );
}
