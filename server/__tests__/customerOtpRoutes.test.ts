import { registerCustomerOtpRoutes } from "../customerOtpRoutes";
import { checkCustomerOtp, OtpError, sendCustomerOtp } from "../services/customerOtp";
import { storage } from "../storage";
import { generateAccessToken } from "../userAuth";

jest.mock("../storage", () => ({ storage: { resolveVerifiedCustomer: jest.fn() } }));
jest.mock("../userAuth", () => ({
  generateAccessToken: jest.fn(() => "access"), generateRefreshToken: jest.fn(() => "refresh"), hashPassword: jest.fn(),
}));
jest.mock("../services/customerOtp", () => ({
  ...jest.requireActual("../services/customerOtp"), checkCustomerOtp: jest.fn(), sendCustomerOtp: jest.fn(),
}));

const phone = "9876543210";
const user = { id: "shared-customer", name: "Existing Name", phone, passwordHash: "never-return" };

function routes() {
  const handlers: Record<string, Function> = {};
  registerCustomerOtpRoutes({ post: (path: string, callback: Function) => { handlers[path] = callback; } } as any);
  return async (action: string, body: Record<string, unknown>, device = "synthetic-device-0001") => {
    const req = { ip: "::1", socket: {remoteAddress:"::1"}, get: () => device, body };
    const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
    res.status.mockReturnValue(res);
    await handlers["/api/user/otp/" + action](req, res);
    return res;
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  (sendCustomerOtp as jest.Mock).mockResolvedValue({ mode: "mock", session: "provider-only" });
  (generateAccessToken as jest.Mock).mockReturnValue("access");
  (storage.resolveVerifiedCustomer as jest.Mock).mockResolvedValue({ user, isNewUser: false });
});
afterEach(() => jest.restoreAllMocks());

test("no lookup occurs during send or after an invalid code, and no provider session is disclosed", async () => {
  const call = routes();
  const sent = await call("send", { phone });
  const body = sent.json.mock.calls[0][0];
  expect(body).toEqual({ challengeId: expect.any(String), codeLength: 6, retryAfterSeconds: 60 });
  expect(JSON.stringify(body)).not.toContain("provider-only");
  expect(storage.resolveVerifiedCustomer).not.toHaveBeenCalled();

  (checkCustomerOtp as jest.Mock).mockRejectedValue(new OtpError(400, "Invalid code"));
  const rejected = await call("verify", { phone, challengeId: body.challengeId, code: "123456" });
  expect(rejected.status).toHaveBeenCalledWith(400);
  expect(storage.resolveVerifiedCustomer).not.toHaveBeenCalled();
  expect(generateAccessToken).not.toHaveBeenCalled();
});

test("OTP creates once and Web and Mobile resolve the same normalized account", async () => {
  const call = routes();
  let now = 0;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  (storage.resolveVerifiedCustomer as jest.Mock).mockResolvedValueOnce({ user, isNewUser: true });
  const web = await call("send", { phone });
  const result = await call("verify", { phone, challengeId: web.json.mock.calls[0][0].challengeId, code: "123456", name: "New" });
  expect(result.json.mock.calls[0][0]).toMatchObject({ user: { id: user.id }, isNewUser: true });
  now += 60_000;
  const mobile = await call("send", { phone: "+91 98765-43210" }, "synthetic-device-0002");
  const returning = await call("verify", { phone: "919876543210", challengeId: mobile.json.mock.calls[0][0].challengeId, code: "345678", name: "Ignored" });
  expect(returning.json.mock.calls[0][0]).toMatchObject({ user: { id: user.id, name: user.name }, accessToken: "access", isNewUser: false });
  expect(returning.json.mock.calls[0][0].user).not.toHaveProperty("passwordHash");
  expect(storage.resolveVerifiedCustomer).toHaveBeenNthCalledWith(2, phone, "Ignored", expect.any(Function));
  expect(generateAccessToken).toHaveBeenNthCalledWith(1, user, true, true);
  expect(generateAccessToken).toHaveBeenNthCalledWith(2, user, true, false);
});

test("concurrent verification and replay issue one session", async () => {
  const call = routes();
  const sent = await call("send", { phone });
  const proof = { phone, challengeId: sent.json.mock.calls[0][0].challengeId, code: "123456" };
  let finish!: () => void;
  (checkCustomerOtp as jest.Mock).mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const first = call("verify", proof);
  expect((await call("verify", proof)).status).toHaveBeenCalledWith(429);
  finish();
  await first;
  expect((await call("verify", proof)).status).toHaveBeenCalledWith(400);
  expect(storage.resolveVerifiedCustomer).toHaveBeenCalledTimes(1);
  expect(generateAccessToken).toHaveBeenCalledTimes(1);
});

test("resend cooldown and expiry are enforced, and verification stops after five attempts", async () => {
  let now = 0;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  const call = routes();
  const sent = await call("send", { phone });
  expect((await call("send", { phone })).status).toHaveBeenCalledWith(429);
  const proof = { phone, challengeId: sent.json.mock.calls[0][0].challengeId, code: "123456" };
  (checkCustomerOtp as jest.Mock).mockRejectedValue(new OtpError(400, "Invalid code"));
  for (let attempt = 0; attempt < 6; attempt++) {
    expect((await call("verify", proof)).status).toHaveBeenCalledWith(400);
  }
  expect(checkCustomerOtp).toHaveBeenCalledTimes(5);
  now = 60_000;
  const resent = await call("send", { phone });
  now += 5 * 60_000;
  expect((await call("verify", { ...proof, challengeId: resent.json.mock.calls[0][0].challengeId })).status).toHaveBeenCalledWith(400);
  expect(checkCustomerOtp).toHaveBeenCalledTimes(5);
  expect(storage.resolveVerifiedCustomer).not.toHaveBeenCalled();
});

test("a missing OTP configuration does not consume the phone cooldown or send quota", async () => {
  const call = routes();
  (sendCustomerOtp as jest.Mock).mockRejectedValue(new OtpError(503, "Phone verification is not configured."));
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await call("send", { phone });
    expect(result.status).toHaveBeenCalledWith(503);
  }

  (sendCustomerOtp as jest.Mock).mockResolvedValue({ mode: "mock", session: "provider-only" });
  const sent = await call("send", { phone });
  expect(sent.json).toHaveBeenCalledWith(expect.objectContaining({ challengeId: expect.any(String) }));
  expect((await call("send", { phone })).status).toHaveBeenCalledWith(429);
  expect(sendCustomerOtp).toHaveBeenCalledTimes(7);
});

test("configuration failures still count toward the client rate limit", async () => {
  const call = routes();
  (sendCustomerOtp as jest.Mock).mockRejectedValue(new OtpError(503, "Phone verification is not configured."));
  for (let attempt = 0; attempt < 10; attempt++) {
    expect((await call("send", { phone })).status).toHaveBeenCalledWith(503);
  }
  expect((await call("send", { phone })).status).toHaveBeenCalledWith(429);
  expect(sendCustomerOtp).toHaveBeenCalledTimes(10);
});
