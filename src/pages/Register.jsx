import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import illustration from '../assets/ilLogin.svg';
import logo from '../assets/logoLogin.png';
import MessageModal from '../components/MessageModal';
import AccountStep from '../components/register/AccountStep';
import PersonalStep from '../components/register/PersonalStep';
import { ROLES } from '../constants/roles';
import { useSession } from '../context/Session';
import { errorMessageId } from '../lib/api';
import { signUp } from '../lib/auth';
import { createProfile, savePendingProfile } from '../lib/pendingProfile';
import { accountErrors, personalErrors } from '../lib/validation';
import './Login.css';
import './Register.css';

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  passwordRepeat: '',
  role: ROLES.CLIENT,
  city: '',
  address: '',
  phone: '',
  idNumber: '',
  birthDate: null,
};

export default function Register() {
  const session = useSession();
  const navigate = useNavigate();
  const [step, setStep] = useState('account');
  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorId, setErrorId] = useState(null);
  const [done, setDone] = useState(false);

  if (!done && session.status === 'ready') {
    return <Navigate to="/home" replace />;
  }

  const errors = step === 'account' ? accountErrors(form) : personalErrors(form);

  function handleChange(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  function handleNext() {
    setTouched(true);
    if (errors.size === 0) {
      setTouched(false);
      setStep('personal');
    }
  }

  async function handleSignUp(event) {
    event.preventDefault();
    setTouched(true);
    if (errors.size > 0) {
      return;
    }
    setSending(true);
    try {
      await signUp(form.email, form.password, form.name.trim());
    } catch (error) {
      setErrorId(errorMessageId(error));
      setSending(false);
      return;
    }
    savePendingProfile(form);
    try {
      await createProfile(form);
    } catch (error) {
      console.warn('[register] profile creation failed, asking again', error);
      await session.refresh();
      navigate('/complete-profile');
      return;
    } finally {
      setSending(false);
    }
    setDone(true);
    await session.refresh();
  }

  return (
    <div className="registro">
      <div className="register-der">
        <div className="slogan">
          <h3>
            <FormattedMessage id="Find" />
          </h3>
        </div>
        <img className="ilLogin" src={illustration} alt="" />
      </div>
      <div className="register-izq">
        <div className="register-izq-content">
          <h1>
            <img className="logoRegistro" src={logo} alt="Handuty" />
          </h1>
          {step === 'account' && (
            <form
              className="register-izq-inputs"
              noValidate
              onSubmit={(event) => event.preventDefault()}
            >
              <AccountStep
                form={form}
                errors={errors}
                touched={touched}
                onChange={handleChange}
                onNext={handleNext}
              />
            </form>
          )}
          {step === 'personal' && (
            <form className="register-izq-inputs" noValidate onSubmit={handleSignUp}>
              <PersonalStep
                form={form}
                errors={errors}
                touched={touched}
                onChange={handleChange}
                onDateChange={(birthDate) => setForm({ ...form, birthDate })}
              />
              <button type="submit" className="botonRegister" disabled={sending}>
                <span>
                  <FormattedMessage id="Create" />
                </span>
              </button>
            </form>
          )}
          <div className="preguntaRegistro">
            <p>
              <FormattedMessage id="Already" />{' '}
              <Link to="/login">
                <span>
                  <FormattedMessage id="Login" />
                </span>
              </Link>
            </p>
          </div>
        </div>
      </div>
      <MessageModal messageId={errorId} onClose={() => setErrorId(null)} />
      <MessageModal
        messageId={done ? 'CuentaExitosa' : null}
        title={<FormattedMessage id="RegisExito" />}
        variant="dark"
        buttonId="Ingresar"
        onClose={() => navigate('/home')}
      />
    </div>
  );
}
