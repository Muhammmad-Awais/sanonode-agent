import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { useNavigate } from '@tanstack/react-router';
import { Button, Col, Container, Form, InputGroup, Row } from 'react-bootstrap';
import { Link } from '/src/utils/router-compat.jsx';
import { useAuth } from '../../../../context/AuthContext';
import { authService } from '../../../../services/authService';
import { authApi } from '../../../../services/authApi';
import { authStorage, mustResetPassword } from '../../../../services/authStorage';
import ChangePassword from '../../../Profiles/EditProfile/ChangePassword';

//Images
import brandImg from '../../../../assets/img/brand-sm.svg';
import backgroundImg from '../../../../assets/img/background.png';
import ForgotPasswordFlow from './ForgotPasswordFlow';

function resolveLoginUserName(typedIdentifier, user) {
    const candidates = [
        user?.userName,
        user?.username,
        typedIdentifier && !String(typedIdentifier).includes('@') ? typedIdentifier : '',
    ];
    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) {
            return candidate.trim();
        }
    }
    return '';
}

const Login = (props) => {
    const navigate = useNavigate();
    const history = props.history;
    const {
        user: sessionUser,
        isAuthenticated,
        mustResetPassword: sessionMustResetPassword,
    } = useAuth();

    const [showPassword, setShowPassword] = useState(false);
    const [forgotPassword, setForgotPassword] = useState(false);
    const [loginError, setLoginError] = useState('');
    const [loginNotice, setLoginNotice] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [loginValues, setLoginValues] = useState({ userName: '', password: '' });
    const [passkeySubmitting, setPasskeySubmitting] = useState(false);
    const [forcePasswordReset, setForcePasswordReset] = useState(false);
    const [resetUserName, setResetUserName] = useState('');

    const showForcedPasswordReset =
        forcePasswordReset ||
        (isAuthenticated && (sessionMustResetPassword || mustResetPassword(sessionUser)));

    useEffect(() => {
        document.title = showForcedPasswordReset
            ? 'Change Password - SanoNode Healthcare'
            : 'Login - SanoNode Healthcare';
    }, [showForcedPasswordReset]);

    const navigateToDashboard = useCallback(() => {
        if (history?.push) {
            history.push('/');
            return;
        }
        navigate({ to: '/' });
    }, [navigate, history]);

    const clearPasswordField = useCallback((formApi) => {
        setLoginValues((values) => ({ ...values, password: '' }));
        setShowPassword(false);
        try {
            formApi?.setFieldValue?.('password', '');
        } catch {
            /* older form library: submit reads loginValues */
        }
    }, []);

    const form = useForm({
        defaultValues: {
            userName: '',
            password: '',
        },
        onSubmit: async ({ value }) => {
            setLoginError('');
            setLoginNotice('');
            setIsSubmitting(true);

            const userName = String(loginValues.userName || value.userName || '').trim();
            const password = loginValues.password || value.password || '';

            if (!userName) {
                setIsSubmitting(false);
                setLoginError('Enter your user name to sign in.');
                return;
            }

            try {
                const snapshot = await authService.login({ email: userName, password });
                clearPasswordField(form);

                if (mustResetPassword(snapshot?.user) || snapshot?.mustResetPassword) {
                    setResetUserName(resolveLoginUserName(userName, snapshot?.user));
                    setForcePasswordReset(true);
                    return;
                }

                navigateToDashboard();
            } catch (error) {
                setLoginError(error.message || 'Unable to sign in. Please try again.');
            } finally {
                clearPasswordField(form);
                setIsSubmitting(false);
            }
        },
    });

    const handlePasskeyLogin = async () => {
        setLoginError('');
        setLoginNotice('');
        setPasskeySubmitting(true);
        const typedUserName = loginValues.userName.trim();
        try {
            const csrf = await authApi.getCsrfToken();
            const snapshot = await authApi.loginWithPasskey({
                email: typedUserName,
                csrfToken: csrf?.token || csrf?.csrfToken,
            });
            clearPasswordField(form);

            if (mustResetPassword(snapshot?.user) || snapshot?.mustResetPassword) {
                setResetUserName(resolveLoginUserName(typedUserName, snapshot?.user));
                setForcePasswordReset(true);
                return;
            }

            navigateToDashboard();
        } catch (error) {
            if (error.name !== 'NotAllowedError') {
                setLoginError(error.message || 'Passkey sign in failed.');
            }
        } finally {
            clearPasswordField(form);
            setPasskeySubmitting(false);
        }
    };

    const handleCancelForcedReset = useCallback(async () => {
        await authService.logout().catch(() => {
            authStorage.clearSession();
        });
        setForcePasswordReset(false);
        setResetUserName('');
        setLoginError('');
        setLoginNotice('');
    }, []);

    // Called directly after Save succeeds and the password hook signs out.
    // No Done button and no automatic login or Dashboard navigation here.
    const handleForcedResetSuccess = useCallback(
        (_payload, doneState) => {
            const updatedUserName = doneState?.userName || resetUserName || loginValues.userName;
            setForcePasswordReset(false);
            setResetUserName('');
            setForgotPassword(false);
            setLoginValues({ userName: updatedUserName, password: '' });
            form.setFieldValue('userName', updatedUserName);
            clearPasswordField(form);
            setLoginError('');
            setLoginNotice('Your password has been updated. Sign in with your new password.');
        },
        [clearPasswordField, form, loginValues.userName, resetUserName]
    );

    const prefilledResetUserName =
        resetUserName || resolveLoginUserName(loginValues.userName, sessionUser);

    return (
        <div
            className="hk-pg-wrapper py-0 login-redesign"
            style={{ backgroundImage: `url(${backgroundImg})` }}
        >
            <div className="hk-pg-body py-0">
                <Container fluid>
                    <Row className="auth-split login-redesign-layout">
                        <Col xl={6} lg={7} md={9} sm={11} xs={12} className="position-relative mx-auto">
                            {showForcedPasswordReset ? (
                                <div className="auth-content flex-column pt-8 pb-md-8 pb-13">
                                    <ChangePassword
                                        variant="dialog"
                                        userName={prefilledResetUserName}
                                        submitLabel="Save"
                                        onCancel={handleCancelForcedReset}
                                        onClose={handleCancelForcedReset}
                                        onSuccess={handleForcedResetSuccess}
                                    />
                                </div>
                            ) : (
                                <div className="auth-content flex-column pt-8 pb-md-8 pb-13 login-card">
                                    <div className="text-center mb-7">
                                        <Link to="/" className="navbar-brand me-0 d-inline-flex align-items-center">
                                            <img src={brandImg} alt="SanoNode" className="brand-img d-inline-block" />
                                            <span className="fs-4 fw-bold ms-2 text-body">SanoNode</span>
                                        </Link>
                                    </div>
                                    {forgotPassword ? (
                                        <ForgotPasswordFlow
                                            initialUserName={loginValues.userName}
                                            onBack={() => setForgotPassword(false)}
                                            onDone={(userName) => {
                                                setLoginValues((values) => ({ ...values, userName, password: '' }));
                                                try {
                                                    form.setFieldValue?.('userName', userName);
                                                } catch {
                                                    /* older form library: the submit reads loginValues anyway */
                                                }
                                                setLoginError('');
                                                setLoginNotice('');
                                                setForgotPassword(false);
                                            }}
                                        />
                                    ) : (
                                        <Form
                                            className="w-100"
                                            onSubmit={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                form.handleSubmit();
                                            }}
                                        >
                                            <Row>
                                                <Col xl={10} sm={11} className="mx-auto login-form-column">
                                                    <div className="text-center mb-4">
                                                        <h4>Sign in to SanoNode Healthcare</h4>
                                                        <p>Securely access your patient records, care workflows, and healthcare dashboard.</p>
                                                    </div>
                                                    <Row className="gx-3">
                                                        <Col as={Form.Group} lg={12} className="mb-3">
                                                            <div className="form-label-group">
                                                                <Form.Label>User Name</Form.Label>
                                                            </div>
                                                            <form.Field
                                                                name="userName"
                                                                children={(field) => (
                                                                    <Form.Control
                                                                        placeholder="Enter your user name"
                                                                        type="text"
                                                                        autoComplete="username"
                                                                        autoCapitalize="none"
                                                                        spellCheck="false"
                                                                        required
                                                                        value={loginValues.userName}
                                                                        onBlur={field.handleBlur}
                                                                        onChange={(e) => {
                                                                            field.handleChange(e.target.value);
                                                                            setLoginValues((values) => ({ ...values, userName: e.target.value }));
                                                                        }}
                                                                    />
                                                                )}
                                                            />
                                                        </Col>
                                                        <Col as={Form.Group} lg={12} className="mb-3">
                                                            <div className="form-label-group">
                                                                <Form.Label>Password</Form.Label>
                                                                <button
                                                                    type="button"
                                                                    className="login-forgot-link"
                                                                    onClick={() => setForgotPassword(true)}
                                                                >
                                                                    Forgot password?
                                                                </button>
                                                            </div>
                                                            <InputGroup className="password-check">
                                                                <span className="input-affix-wrapper affix-wth-text">
                                                                    <form.Field
                                                                        name="password"
                                                                        children={(field) => (
                                                                            <Form.Control
                                                                                placeholder="Enter your password"
                                                                                autoComplete="current-password"
                                                                                spellCheck="false"
                                                                                required
                                                                                value={loginValues.password}
                                                                                onBlur={field.handleBlur}
                                                                                onChange={(e) => {
                                                                                    field.handleChange(e.target.value);
                                                                                    setLoginValues((values) => ({ ...values, password: e.target.value }));
                                                                                }}
                                                                                type={showPassword ? 'text' : 'password'}
                                                                            />
                                                                        )}
                                                                    />
                                                                    <Link
                                                                        to="#"
                                                                        className="input-suffix text-primary text-uppercase fs-8 fw-medium"
                                                                        onClick={(e) => {
                                                                            e.preventDefault();
                                                                            setShowPassword((prev) => !prev);
                                                                        }}
                                                                    >
                                                                        {showPassword ? <span>Hide</span> : <span>Show</span>}
                                                                    </Link>
                                                                </span>
                                                            </InputGroup>
                                                        </Col>
                                                    </Row>
                                                    {loginNotice && (
                                                        <div className="alert alert-success" role="status">
                                                            {loginNotice}
                                                        </div>
                                                    )}
                                                    {loginError && (
                                                        <div className="alert alert-danger" role="alert">
                                                            {loginError}
                                                        </div>
                                                    )}
                                                    <div className="d-flex justify-content-center">
                                                        <Form.Check id="logged_in" className="form-check-sm mb-3">
                                                            <Form.Check.Input type="checkbox" defaultChecked />
                                                            <Form.Check.Label className="text-muted fs-7">Keep me signed in</Form.Check.Label>
                                                        </Form.Check>
                                                    </div>
                                                    <Button
                                                        variant="primary"
                                                        type="submit"
                                                        className="btn-uppercase btn-block"
                                                        disabled={isSubmitting}
                                                    >
                                                        {isSubmitting ? 'Signing in...' : 'Sign in'}
                                                    </Button>
                                                    <div className="text-center text-muted my-3">or</div>
                                                    <Button
                                                        variant="outline-primary"
                                                        type="button"
                                                        className="btn-block login-passkey-button"
                                                        style={{ display: 'block', width: '100%', visibility: 'visible', opacity: 1 }}
                                                        onClick={handlePasskeyLogin}
                                                        disabled={passkeySubmitting || !loginValues.userName.trim()}
                                                    >
                                                        {passkeySubmitting ? 'Verifying passkey...' : 'Sign in with passkey'}
                                                    </Button>
                                                </Col>
                                            </Row>
                                        </Form>
                                    )}
                                </div>
                            )}
                        </Col>
                        <Col xs={12} className="login-feature-bar">
                            <div><strong>Patient Records</strong><span>Centralized &amp; secure</span></div>
                            <div><strong>Care Workflows</strong><span>Coordinate care with your team</span></div>
                            <div><strong>Visits &amp; Scheduling</strong><span>Plan, track, and manage visits</span></div>
                            <div><strong>Secure &amp; HIPAA Compliant</strong><span>Privacy and security by design</span></div>
                        </Col>
                    </Row>
                </Container>
            </div>
        </div>
    );
};

export default Login;
