import {businessOn, choicesFresh} from "../businessSwitchState";

// Called only after scope, distinct server secrets and provider checks.
// Mock delivery uses synthetic subjects and wa_settings, never the live notification channel.
export function directQaEnabled(hosted:boolean, meta:boolean) {
  return hosted && choicesFresh() && (!meta || businessOn("whatsapp",false));
}
