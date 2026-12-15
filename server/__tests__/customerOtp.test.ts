import axios from "axios";
import { checkCustomerOtp, normalizeCustomerPhone, sendCustomerOtp } from "../services/customerOtp";

jest.mock("axios");
const get = axios.get as jest.Mock;
const env = process.env;
const phone = "9876543210";
const providerId = "5D6EBEE6-EC04-4776-846D-3600422BD9EF";

beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...env, NODE_ENV: "test", CUSTOMER_OTP_PROVIDER: "2factor",
    TWO_FACTOR_API_KEY: "synthetic-2factor-provider-key", TWO_FACTOR_OTP_TEMPLATE: "ROTIHAI_OTP",
    JWT_SECRET: "a-long-synthetic-secret-for-unit-tests" };
});
afterEach(() => { process.env = env; });

test("normalizes Indian phone aliases and rejects invalid input", () => {
  expect(normalizeCustomerPhone("+91 98765-43210")).toBe(phone);
  expect(normalizeCustomerPhone("919876543210")).toBe(phone);
  expect(() => normalizeCustomerPhone("1234")).toThrow();
  expect(() => normalizeCustomerPhone({ phone })).toThrow();
});

test("invalid provider configuration fails before any network request", async () => {
  process.env.TWO_FACTOR_API_KEY = "REPLACE_WITH_PROVIDER_KEY";
  await expect(sendCustomerOtp(phone, false)).rejects.toMatchObject({ status: 503 });
  expect(get).not.toHaveBeenCalled();
});

test("2Factor send and verify use the same provider session and require OTP Matched", async () => {
  get.mockResolvedValueOnce({ data: { Status: "Success", Details: providerId } });
  const challenge = await sendCustomerOtp(phone, false);
  expect(get.mock.calls[0][0]).toBe("https://2factor.in/API/V1/synthetic-2factor-provider-key/SMS/+919876543210/AUTOGEN/ROTIHAI_OTP");
  expect(get.mock.calls[0][1]).toMatchObject({ timeout: 8000, maxRedirects: 0 });
  get.mockResolvedValueOnce({ data: { Status: "Success", Details: "Unexpected response" } });
  await expect(checkCustomerOtp(phone, "123456", challenge, false)).rejects.toMatchObject({ status: 400 });
  get.mockResolvedValueOnce({ data: { Status: "Success", Details: "OTP Matched" } });
  await expect(checkCustomerOtp(phone, "123456", challenge, false)).resolves.toBeUndefined();
  expect(get.mock.calls[2][0]).toContain("/SMS/VERIFY/" + providerId + "/123456");
});

test("malformed codes never reach the provider and transport failures hide details", async () => {
  await expect(checkCustomerOtp(phone, "123", {mode:"2factor", session:providerId}, false)).rejects.toMatchObject({ status: 400 });
  expect(get).not.toHaveBeenCalled();
  get.mockRejectedValue(new Error("secret provider response"));
  await expect(sendCustomerOtp(phone, false)).rejects.toMatchObject({ status: 502, message: "Phone verification is temporarily unavailable. Please try again." });
});

test("mock sends no SMS and refuses remote, unlisted, and production requests", async () => {
  process.env.CUSTOMER_OTP_PROVIDER = "mock";
  process.env.CUSTOMER_OTP_MOCK_PHONES = phone;
  process.env.CUSTOMER_OTP_MOCK_CODE = "123456";
  const challenge = await sendCustomerOtp(phone, true);
  await expect(checkCustomerOtp(phone, "123456", challenge, true)).resolves.toBeUndefined();
  await expect(checkCustomerOtp(phone, "123455", challenge, true)).rejects.toMatchObject({status:400});
  await expect(sendCustomerOtp(phone, false)).rejects.toMatchObject({status:503});
  await expect(sendCustomerOtp("9876543211", true)).rejects.toMatchObject({status:503});
  process.env.NODE_ENV = "production";
  await expect(sendCustomerOtp(phone, true)).rejects.toMatchObject({status:503});
  await expect(checkCustomerOtp(phone, "123456", challenge, true)).rejects.toMatchObject({status:503});
  expect(get).not.toHaveBeenCalled();
});

test("shared static OTP requires its disposable DB, direct loopback, allowlist and matching purpose", async () => {
  const fixture = "9000000050";
  Object.assign(process.env, {
    CUSTOMER_OTP_PROVIDER: "mock",
    ROTIHAI_DEV_STATIC_OTP_ENABLED: "true",
    ROTIHAI_DEV_STATIC_OTP_CODE: "246810",
    ROTIHAI_DEV_STATIC_OTP_ALLOWLIST: fixture,
    DATABASE_URL: "postgres://rotihai_ops_fixture:unused@127.0.0.1:5544/rotihai_ops_combined",
  });
  const challenge = await sendCustomerOtp(fixture, true, "customer");
  await expect(checkCustomerOtp(fixture, "246810", challenge, true, "customer")).resolves.toBeUndefined();
  await expect(checkCustomerOtp(fixture, "246810", challenge, true, "partner")).rejects.toMatchObject({ status: 400 });
  await expect(checkCustomerOtp(fixture, "246810", challenge, true, "rider")).rejects.toMatchObject({ status: 400 });
  await expect(sendCustomerOtp(fixture, false)).rejects.toMatchObject({ status: 503 });
  await expect(sendCustomerOtp(phone, true)).rejects.toMatchObject({ status: 503 });
  process.env.DATABASE_URL = "postgres://dev:unused@127.0.0.1:5544/development";
  await expect(sendCustomerOtp(fixture, true)).rejects.toMatchObject({ status: 503 });
  process.env.NODE_ENV = "production";
  await expect(checkCustomerOtp(fixture, "246810", challenge, true)).rejects.toMatchObject({ status: 503 });
  expect(get).not.toHaveBeenCalled();
});

test.each(["customer", "partner", "rider"] as const)(
  "only a disposable USB pilot accepts an operator-supplied phone for %s",
  async purpose => {
    const pilotPhone = "8123456789";
    Object.assign(process.env, {
      ROTIHAI_DEV_STATIC_OTP_ENABLED: "true",
      ROTIHAI_DEV_STATIC_OTP_CODE: "246810",
      ROTIHAI_DEV_STATIC_OTP_ALLOWLIST: pilotPhone,
      DATABASE_URL: "postgres://rotihai_ops_fixture:unused@127.0.0.1:5544/rotihai_ops_combined",
    });
    delete process.env.ROTIHAI_OPS_USB_PILOT;
    await expect(sendCustomerOtp(pilotPhone, true, purpose)).rejects.toMatchObject({ status: 503 });
    process.env.ROTIHAI_OPS_USB_PILOT = "true";
    const challenge = await sendCustomerOtp(pilotPhone, true, purpose);
    await expect(checkCustomerOtp(pilotPhone, "246810", challenge, true, purpose)).resolves.toBeUndefined();
    await expect(sendCustomerOtp("8123456788", true, purpose)).rejects.toMatchObject({ status: 503 });
    process.env.NODE_ENV = "production";
    const providerKey = { customer: "CUSTOMER_OTP_PROVIDER", partner: "ROTIHAI_PARTNER_OTP_PROVIDER", rider: "ROTIHAI_RIDER_OTP_PROVIDER" }[purpose];
    process.env[providerKey] = "mock";
    await expect(checkCustomerOtp(pilotPhone, "246810", challenge, true, purpose)).rejects.toMatchObject({ status: 503 });
    expect(get).not.toHaveBeenCalled();
  },
);

test.each(["customer","partner","rider"] as const)("hosted QA verifies %s only for registered testers", async purpose => {
  const ref = "sxbkqyuhmpvvnybvtttc";
  process.env = {
    ...process.env, RENDER:"true", NODE_ENV:"production", ENABLE_VITE:"false",
    ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_FEATURES_ENABLED:"true", ROTIHAI_QA_TEST_PHONES:phone,
    ROTIHAI_QA_SUPABASE_REF:ref, ROTIHAI_PRODUCTION_SUPABASE_REFS:"b".repeat(20),
    ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.example.invalid",
    DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    ROTIHAI_PARTNER_OTP_PROVIDER:"2factor", ROTIHAI_PARTNER_OTP_TEMPLATE:"PARTNER_OTP",
    ROTIHAI_RIDER_OTP_PROVIDER:"2factor", ROTIHAI_RIDER_OTP_TEMPLATE:"RIDER_OTP",
  };
  await expect(sendCustomerOtp("9000000001",false,purpose)).rejects.toMatchObject({status:503});
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce({data:{Status:"Success",Details:providerId}});
  const challenge = await sendCustomerOtp(phone,false,purpose);
  get.mockResolvedValueOnce({data:{Status:"Success",Details:"OTP Matched"}});
  await expect(checkCustomerOtp(phone,"123456",challenge,false,purpose)).resolves.toBeUndefined();
});
