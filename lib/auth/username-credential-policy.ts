import { z } from "zod";

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_PATTERN = "[A-Za-z0-9_.]+";
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;
export const CREDENTIAL_SETUP_MAX_AGE = 10 * 60 * 1000;
export const CREDENTIAL_ACCOUNT_HEADER = "x-zyx-credential-account";

export const usernameSchema = z.string().trim().min(USERNAME_MIN_LENGTH).max(USERNAME_MAX_LENGTH)
  .regex(new RegExp(`^${USERNAME_PATTERN}$`));
export const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
