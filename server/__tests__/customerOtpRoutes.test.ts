import { registerCustomerOtpRoutes } from "../customerOtpRoutes";
import { checkCustomerOtp, OtpError } from "../services/customerOtp";
import { storage } from "../storage";
import { generateAccessToken } from "../userAuth";

jest.mock("../storage", () => ({ storage: {
  getUserByPhone: jest.fn(), createUser: jest.fn(), updateUserLastLogin: jest.fn(),
} }));
jest.mock("../userAuth", () => ({
  generateAccessToken: jest.fn(() => "access"), generateRefreshToken: jest.fn(() => "refresh"), hashPassword: jest.fn(),
}));
jest.mock("../services/customerOtp", () => ({
  ...jest.requireActual("../services/customerOtp"), checkCustomerOtp: jest.fn(), sendCustomerOtp: jest.fn(),
}));
function handler() {
  const handlers: Record<string, Function> = {};
  registerCustomerOtpRoutes({ post: (path: string, callback: Function) => { handlers[path] = callback; } } as any);
  return handlers["/api/user/otp/verify"];
}
function response() {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}
beforeEach(() => { jest.clearAllMocks(); });

test("rejected OTP never looks up an account or issues a session", async () => {
  (checkCustomerOtp as jest.Mock).mockRejectedValue(new OtpError(400, "Invalid code"));
  const res = response();
  await handler()({ ip: "test-rejected", body: { phone: "9876543210", code: "123456" } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(storage.getUserByPhone).not.toHaveBeenCalled();
  expect(storage.createUser).not.toHaveBeenCalled();
  expect(generateAccessToken).not.toHaveBeenCalled();
});
test("approved OTP returns only public customer fields and tokens", async () => {
  (checkCustomerOtp as jest.Mock).mockResolvedValue(undefined);
  (storage.getUserByPhone as jest.Mock).mockResolvedValue({ id: "user", name: "Test", phone: "9876543211", passwordHash: "never-return" });
  const res = response();
  await handler()({ ip: "test-approved", body: { phone: "9876543211", code: "123456" } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ accessToken: "access", refreshToken: "refresh", isNewUser: false }));
  expect(res.json.mock.calls[0][0].user).not.toHaveProperty("passwordHash");
});
