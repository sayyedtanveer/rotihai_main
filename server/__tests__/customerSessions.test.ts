import jwt from "jsonwebtoken";
import type { User } from "@shared/schema";
import { generateAccessToken, generateRefreshToken, verifyToken } from "../userAuth";

const secret = "a-long-synthetic-secret-for-unit-tests";
const user = { id:"shared-customer", phone:"9876543210", name:"Test" } as User;
const env = process.env;
beforeEach(() => { process.env = { ...env, NODE_ENV: "test", JWT_SECRET: secret, CUSTOMER_OTP_PROVIDER: "2factor" }; });
afterEach(() => { process.env = env; });

test("legacy phone-only sessions and refresh tokens cannot read customer data", () => {
  const phoneOnly = jwt.sign({userId:user.id, phone:user.phone}, secret);
  expect(verifyToken(phoneOnly)).toBeNull();
  expect(verifyToken(generateRefreshToken(user, true))).toBeNull();
  expect(verifyToken(jwt.sign({userId:user.id, phone:user.phone, phoneVerified:true}, secret, {expiresIn:"30d"}))).toBeNull();
  expect(verifyToken(jwt.sign({userId:user.id, phone:user.phone, phoneVerified:true}, secret, {expiresIn:-1}))).toBeNull();
});

test("current and prior OTP-verified access sessions restore without sending another code", () => {
  expect(verifyToken(generateAccessToken(user, true))?.userId).toBe(user.id);
  expect(verifyToken(jwt.sign({userId:user.id, phone:user.phone, phoneVerified:true}, secret, {expiresIn:"7d"}))?.userId).toBe(user.id);
});

test("a local mock session cannot be used with production signing configuration", () => {
  process.env.CUSTOMER_OTP_PROVIDER = "mock";
  const token = generateAccessToken(user, true);
  expect(verifyToken(token)?.userId).toBe(user.id);
  process.env.NODE_ENV = "production";
  expect(verifyToken(token)).toBeNull();
  delete process.env.JWT_SECRET;
  expect(verifyToken(token)).toBeNull();
});

test("referral signup provenance is signed only into the first verified signup access session", () => {
  expect(verifyToken(generateAccessToken(user, true, true))?.referralSignup).toBe(true);
  expect(verifyToken(generateAccessToken(user, true))?.referralSignup).toBeUndefined();
  expect(verifyToken(generateAccessToken(user, false, true))).toBeNull();
});
