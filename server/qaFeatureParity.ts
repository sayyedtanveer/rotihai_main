import { managedChoices } from "./businessSwitchState";
import {
  validateHostedQa, hostedFeatures, hostedRestricted, onboardingRuntimeEnabled,
  hostedQaAgreementWritesEnabled, pilotRuntime,
} from "./hostedQaPolicy";

type Fact = Readonly<{key: string; value: string; on: boolean | null}>;
type Category = "candidate-on" | "candidate-off";
type Reporter = (id: string, category: Category) => void;

// Only the private report builder supplies facts. Never pass raw provider values to the reporter.
export function observeQaParity(
  env: NodeJS.ProcessEnv,
  rows: readonly Fact[],
  report: Reporter = (id, category) => console.warn(id, category),
): number {
  try {
    if (env.ROTIHAI_HOSTED_QA !== "true" || env.RENDER !== "true" ||
        env.NODE_ENV !== "production") return 0;
    validateHostedQa(env);
    let checks = 0;
    const compare = (id: string, legacy: boolean, candidate: boolean) => {
      checks++;
      if (legacy !== candidate) report(id, candidate ? "candidate-on" : "candidate-off");
    };
    // Reconstruct inheritance independently from the redacted enum, including opt-out defaults.
    const flags = new Map<string, boolean>();
    for (const row of rows) {
      if (row.on === null) continue;
      const inherited = row.key === "ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED"
        ? row.value !== "false" : row.value === "true";
      flags.set(row.key, inherited);
      compare(row.key, row.on, inherited);
    }
    const master = flags.get("ROTIHAI_QA_FEATURES_ENABLED") === true;
    compare("hosted-features", hostedFeatures(env), master);
    compare("pilot-runtime", pilotRuntime(env), master);
    compare("worker-eligibility", !hostedRestricted(env) && !env.ROTIHAI_LOCAL_QA_MODE,
      master && !env.ROTIHAI_LOCAL_QA_MODE);
    compare("agreement-writes", hostedQaAgreementWritesEnabled(env),
      flags.get("ROTIHAI_QA_AGREEMENT_WRITES_ENABLED") === true);
    compare("onboarding-runtime", onboardingRuntimeEnabled(env),
      (env===process.env && managedChoices() && master) || flags.get("ROTIHAI_QA_ONBOARDING_WRITES_ENABLED") === true);
    return checks;
  } catch {
    // Unverified environment or observer failure. Never affect the legacy report or log exceptions.
    return 0;
  }
}
