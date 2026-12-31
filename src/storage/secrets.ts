import { deletePasswords, getPasswords, setPasswords } from "tauri-plugin-keyring-store-api";

/** Platform-backed secret storage (Android Keystore / Keychain / Credential Manager). */
const TOKEN_ACCOUNT = "todogh.github_token";

export async function saveToken(token: string): Promise<void> {
  await setPasswords([{ account: TOKEN_ACCOUNT, secret: token }]);
}

export async function loadToken(): Promise<string | null> {
  const [token] = await getPasswords([TOKEN_ACCOUNT]);
  return token ?? null;
}

export async function clearToken(): Promise<void> {
  await deletePasswords([TOKEN_ACCOUNT]);
}
