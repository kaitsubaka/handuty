// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntlProvider } from 'react-intl';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ApiError } from '../src/lib/api';
import es from '../src/locales/es.json';

const auth = vi.hoisted(() => ({ signIn: vi.fn() }));
const session = vi.hoisted(() => ({ status: 'signedOut', refresh: vi.fn() }));

vi.mock('../src/lib/auth', () => auth);
vi.mock('../src/context/Session', () => ({ useSession: () => session }));

const { default: Login } = await import('../src/pages/Login');

function renderLogin() {
  return render(
    <IntlProvider locale="es" messages={es}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    </IntlProvider>,
  );
}

async function signInWith(user, password) {
  await user.type(screen.getByLabelText(es.Mail), 'worker@example.com');
  await user.type(screen.getByLabelText(es.Password), password);
  await user.click(screen.getByRole('button', { name: es.Login }));
}

describe('Login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('signs in and refreshes the session', async () => {
    auth.signIn.mockResolvedValue({});
    const user = userEvent.setup();
    renderLogin();

    await signInWith(user, 'Str0ng!Pass');

    expect(auth.signIn).toHaveBeenCalledWith('worker@example.com', 'Str0ng!Pass');
    expect(session.refresh).toHaveBeenCalled();
  });

  it('shows a translated message when the credentials are wrong', async () => {
    auth.signIn.mockRejectedValue(new ApiError([{ code: 'invalid_credentials', message: 'no' }]));
    const user = userEvent.setup();
    renderLogin();

    await signInWith(user, 'Str0ng!Pass');

    expect(await screen.findByText(es['error.WRONG_CREDENTIALS'])).toBeTruthy();
    expect(session.refresh).not.toHaveBeenCalled();
  });
});
