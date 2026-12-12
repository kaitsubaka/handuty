import { backend } from './backend';
import { ApiError } from './api';

function must({ data, error }) {
  if (error) {
    throw new ApiError([error]);
  }
  return data;
}

/** The signed-in user's id, or `null` when signed out. */
export async function currentUserId() {
  const { data } = await backend().auth.getSession();
  return data?.session?.user?.id ?? null;
}

export async function signIn(email, password) {
  return must(await backend().auth.signIn.email({ email: email.trim(), password }));
}

/** Creates the account; the backend signs it in right away (`autoSignIn`). */
export async function signUp(email, password, name) {
  return must(await backend().auth.signUp.email({ email: email.trim(), password, name }));
}

export async function signOut() {
  const { error } = await backend().auth.signOut();
  if (error) {
    throw new ApiError([error]);
  }
}
