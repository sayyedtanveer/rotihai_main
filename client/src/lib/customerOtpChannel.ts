// Only the hosted QA site opts in. The server owns channel eligibility and recipient checks.
export async function customerOtpRequest(
  phone: string | undefined,
  origin: string,
  options: () => Promise<{data: {preferred?: unknown}}>
) {
  if (origin !== "https://rotihai-qa-frontend.onrender.com") return {phone};
  const {data} = await options();
  const channel = data?.preferred;
  if (channel !== "whatsapp" && channel !== "default") {
    throw new Error("Verification is unavailable right now. Try again later.");
  }
  return {phone, channel};
}
