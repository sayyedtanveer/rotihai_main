import axios from "axios";
import { checkCustomerOtp, normalizeCustomerPhone, sendCustomerOtp } from "../services/customerOtp";

jest.mock("axios");
const post = axios.post as jest.Mock;
const originalEnv = { ...process.env };

beforeEach(() => {
  jest.resetAllMocks();
  process.env.TWILIO_ACCOUNT_SID = "AC" + "a".repeat(32);
  process.env.TWILIO_AUTH_TOKEN = "test-only-token";
  process.env.TWILIO_VERIFY_SERVICE_SID = "VA" + "b".repeat(32);
  process.env.TWILIO_VERIFY_CODE_LENGTH = "6";
  process.env.JWT_SECRET = "test-only-secret";
});
afterAll(() => { process.env = originalEnv; });

test("normalizes Indian phone numbers and rejects invalid input", () => {
  expect(normalizeCustomerPhone("+919876543210")).toBe("9876543210");
  expect(() => normalizeCustomerPhone("1234")).toThrow();
  expect(() => normalizeCustomerPhone({ phone: "9876543210" })).toThrow();
});
test("dummy configuration fails before contacting Twilio", async () => {
  process.env.TWILIO_VERIFY_SERVICE_SID = "YOUR_TWILIO_VERIFY_SERVICE_SID";
  await expect(sendCustomerOtp("9876543210")).rejects.toMatchObject({ status: 503 });
  expect(post).not.toHaveBeenCalled();
});
test("requests SMS with E.164 number and returns no OTP", async () => {
  post.mockResolvedValue({ data: { status: "pending" } });
  await expect(sendCustomerOtp("9876543210")).resolves.toEqual({ codeLength: 6, retryAfterSeconds: 60 });
  expect(post.mock.calls[0][1]).toBe("To=%2B919876543210&Channel=sms");
});
test("only approved verification succeeds", async () => {
  post.mockResolvedValue({ data: { status: "pending" } });
  await expect(checkCustomerOtp("9876543210", "123456")).rejects.toMatchObject({ status: 400 });
  post.mockResolvedValue({ data: { status: "approved" } });
  await expect(checkCustomerOtp("9876543210", "123456")).resolves.toBeUndefined();
});
test("malformed codes never reach the provider", async () => {
  await expect(checkCustomerOtp("9876543210", "123")).rejects.toMatchObject({ status: 400 });
  expect(post).not.toHaveBeenCalled();
});
test("provider failures do not leak provider details", async () => {
  post.mockRejectedValue(new Error("secret provider response"));
  await expect(sendCustomerOtp("9876543210")).rejects.toMatchObject({ status: 502, message: "Phone verification is temporarily unavailable. Please try again." });
});
