import API_BASE_URL from '../apiConfig';
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FaGoogle,
  FaEnvelope,
  FaLock,
  FaUser,
  FaEye,
  FaEyeSlash,
  FaArrowLeft
} from 'react-icons/fa';
import './AuthPage.css';
import { useNavigate } from "react-router-dom";
import { GoogleOAuthProvider, useGoogleLogin } from '@react-oauth/google';

const AuthPage = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isLogin, setIsLogin] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [signupBusy, setSignupBusy] = useState(false);

  const navigate = useNavigate();

  /* ===== Animations ===== */
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.1, delayChildren: 0.2 }
    },
    exit: { opacity: 0, x: -20, transition: { duration: 0.2 } }
  };

  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: { type: 'spring', stiffness: 300, damping: 24 }
    }
  };

  const brandingVariants = {
    hidden: { x: -50, opacity: 0 },
    visible: {
      x: 0,
      opacity: 1,
      transition: { duration: 0.8, ease: "easeOut", staggerChildren: 0.2 }
    }
  };

  /* ===== Backend logic ===== */
  const handleSendSignupOtp = async () => {
    setError("");
    setSuccess("");

    if (!acceptedTerms) {
      setError("Please accept Terms & Privacy Policy");
      return;
    }

    setSignupBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/signup/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });

      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { message: `Server error (${res.status}). Please restart the backend server.` };
      }

      if (!res.ok) {
        setError(data.message || "Failed to send verification OTP");
      } else {
        setOtpSent(true);
        setOtp("");
        setSuccess(data.message || `Verification OTP sent to ${email}`);
      }
    } catch {
      setError("Server not reachable");
    } finally {
      setSignupBusy(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    if (!otpSent) {
      await handleSendSignupOtp();
      return;
    }

    setError("");
    setSuccess("");
    if (!otp.trim()) {
      setError("Please enter the verification OTP sent to your email");
      return;
    }

    setSignupBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/signup/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp })
      });

      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { message: `Server error (${res.status}). Please restart the backend server.` };
      }

      if (!res.ok) {
        setError(data.message || "OTP verification failed");
      } else {
        setSuccess(data.message || "Email verified! Signup successful");
        setOtpSent(false);
        setOtp("");
        setIsLogin(true);
      }
    } catch {
      setError("Server not reachable");
    } finally {
      setSignupBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoggingIn(true);

    try {
      const loginHeaders = { "Content-Type": "application/json" };
      if (String(email || "").trim().toLowerCase() === "testadmin@etosm.in") {
        loginHeaders["x-admin-db"] = "test";
      }
      const res = await fetch(`${API_BASE_URL}/login`, {
        method: "POST",
        headers: loginHeaders,
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || "Login failed");
        setLoggingIn(false);
        return;
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      const adminPath =
        String(data.user.email || "").toLowerCase() === "testadmin@etosm.in"
          ? "/admintest"
          : "/admin";
      window.location.href = data.user.isAdmin ? adminPath : "/";
    } catch (err) {
      setError("Server not reachable");
      setLoggingIn(false);
    }
  };

  const loginWithGoogle = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      try {
        // Since useGoogleLogin gives an access token, we can just fetch the user info from google
        const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
        });
        const userInfo = await userInfoRes.json();
        
        // Now that we have the email, name, we can hit our backend or just use a custom route
        // We'll create a custom google-login route that takes email and name
        const res = await fetch(`${API_BASE_URL}/google-login-custom`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: userInfo.email, name: userInfo.name })
        });
        
        const data = await res.json();
        if (!res.ok) {
          setError(data.message || "Google Login failed");
          return;
        }

        localStorage.setItem("token", data.token);
        localStorage.setItem("user", JSON.stringify(data.user));
        const adminPath =
        String(data.user.email || "").toLowerCase() === "testadmin@etosm.in"
          ? "/admintest"
          : "/admin";
      window.location.href = data.user.isAdmin ? adminPath : "/";
      } catch (err) {
        setError("Google Login failed");
      }
    },
    onError: () => {
      setError("Google Login Failed");
    }
  });

  return (
    <div className="auth-container">
      <button className="back-btn-auth" onClick={() => navigate("/")}>
        <FaArrowLeft /> Back to Store
      </button>

      <div className="auth-content">
        {/* ================= LEFT BRANDING ================= */}
        <motion.div
          className="auth-branding"
          initial="hidden"
          animate="visible"
          variants={brandingVariants}
        >
          

          <motion.h2 variants={itemVariants} className="brand-headline">
            Power Your <br />
            <span className="highlight-text">Electronics Innovation</span>
          </motion.h2>

          <motion.p variants={itemVariants} className="brand-subtext">
            High-quality components, BMS, and power supplies for your engineering needs.
          </motion.p>

          <motion.div variants={itemVariants} className="brand-stats">
            <div className="stat-item">
              <h3>Quality</h3>
              <p>Electronics</p>
            </div>
            <div className="stat-item">
              <h3>Secure</h3>
              <p>Transactions</p>
            </div>
            <div className="stat-item">
              <h3>Fast</h3>
              <p>Delivery</p>
            </div>
          </motion.div>
        </motion.div>

        {/* ================= 2. CENTER: ETOSM LOGO ================= */}
        <motion.div
          className="auth-center-logo"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.15 }}
        >
          <img src="/logo1.png" alt="ETOSM Technology" className="center-brand-logo" />
        </motion.div>

        {/* ================= RIGHT FORM ================= */}
        <div className="auth-form-card">
          <div className="auth-tabs">
            <button
              className={`auth-tab ${isLogin ? 'active' : ''}`}
              onClick={() => {
                setIsLogin(true);
                setOtpSent(false);
                setOtp("");
                setError("");
                setSuccess("");
              }}
            >
              Login
            </button>
            <button
              className={`auth-tab ${!isLogin ? 'active' : ''}`}
              onClick={() => {
                setIsLogin(false);
                setOtpSent(false);
                setOtp("");
                setError("");
                setSuccess("");
              }}
            >
              Sign Up
            </button>
          </div>

          <AnimatePresence mode="wait">
            {isLogin ? (
              <motion.div
                key="login"
                variants={containerVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="form-container"
              >
                <motion.div variants={itemVariants}>
                  <h2>Welcome Back ⚡</h2>
                  <p className="form-subtitle">Login to explore ETOSM Technology</p>
                </motion.div>

                <form onSubmit={handleLogin}>
                  <motion.div variants={itemVariants} className="input-group">
                    <label>Email Address</label>
                    <div className="input-wrapper">
                      <FaEnvelope className="input-icon" />
                      <input
                        type="email"
                        placeholder="email@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </motion.div>

                  <motion.div variants={itemVariants} className="input-group">
                    <label>Password</label>
                    <div className="input-wrapper">
                      <FaLock className="input-icon" />
                      <input
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                  </motion.div>

                  <motion.div variants={itemVariants} className="form-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                    <label className="remember-me" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.9rem', color: '#4b5563' }}>
                      <input type="checkbox" /> Remember me
                    </label>
                    <a href="#" className="forgot-password" onClick={(e) => { e.preventDefault(); navigate("/forgot-password"); }} style={{ color: '#e3000f', textDecoration: 'none', fontSize: '0.9rem', fontWeight: '600' }}>
                      Forgot Password?
                    </a>
                  </motion.div>

                  {error && <p className="error-text" style={{ color: 'red', fontWeight: 'bold', textAlign: 'center', margin: '10px 0' }}>{error}</p>}
                  {success && <p className="success-text" style={{ color: '#10b981', fontWeight: 'bold', textAlign: 'center', margin: '10px 0' }}>{success}</p>}

                  <motion.button
                    variants={itemVariants}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    type="submit"
                    className="submit-btn"
                    disabled={loggingIn}
                  >
                    {loggingIn ? "Logging in..." : "Login to Store"}
                  </motion.button>
                </form>
              </motion.div>
            ) : (
              <motion.div
                key="signup"
                variants={containerVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="form-container"
              >
                <motion.div variants={itemVariants}>
                  <h2>Create ETOSM Account</h2>
                  <p className="form-subtitle">Join us & build the future</p>
                </motion.div>

                <form onSubmit={handleSignup}>
                  <motion.div variants={itemVariants} className="input-group">
                    <label>Your Name</label>
                    <div className="input-wrapper">
                      <FaUser className="input-icon" />
                      <input
                        type="text"
                        placeholder="Name"
                        value={name}
                        disabled={otpSent}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                  </motion.div>

                  <motion.div variants={itemVariants} className="input-group">
                    <label>Email Address</label>
                    <div className="input-wrapper">
                      <FaEnvelope className="input-icon" />
                      <input
                        type="email"
                        placeholder="email@example.com"
                        value={email}
                        disabled={otpSent}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </motion.div>

                  <motion.div variants={itemVariants} className="input-group">
                    <label>Password</label>
                    <div className="input-wrapper">
                      <FaLock className="input-icon" />
                      <input
                        type={showPassword ? "text" : "password"}
                        placeholder="Create a strong password"
                        value={password}
                        disabled={otpSent}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                    <span className="input-hint">
                      Use a strong password for secure access
                    </span>
                  </motion.div>

                  {otpSent && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="input-group"
                    >
                      <label>Email Verification OTP</label>
                      <div className="input-wrapper">
                        <FaLock className="input-icon" />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="Enter 6-digit OTP from your email"
                          value={otp}
                          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                        />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '13px' }}>
                        <button
                          type="button"
                          onClick={handleSendSignupOtp}
                          disabled={signupBusy}
                          style={{ background: 'none', border: 'none', color: '#e3000f', cursor: 'pointer', padding: 0, fontWeight: 600 }}
                        >
                          Resend OTP
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtp("");
                            setError("");
                            setSuccess("");
                          }}
                          style={{ background: 'none', border: 'none', color: '#6b7280', cursor: 'pointer', padding: 0 }}
                        >
                          Change Email
                        </button>
                      </div>
                    </motion.div>
                  )}

                  {!otpSent && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="form-actions checkbox-only"
                    >
                      <label className="terms-check">
                        <input
                          type="checkbox"
                          checked={acceptedTerms}
                          onChange={(e) => setAcceptedTerms(e.target.checked)}
                        />
                        I agree to the ETOSM Technology Terms of Service and Privacy Policy
                      </label>
                    </motion.div>
                  )}

                  {error && <p className="error-text" style={{ color: 'red', fontWeight: 'bold', textAlign: 'center', margin: '10px 0' }}>{error}</p>}
                  {success && <p className="success-text" style={{ color: '#10b981', fontWeight: 'bold', textAlign: 'center', margin: '10px 0' }}>{success}</p>}

                  <motion.button
                    variants={itemVariants}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    type="submit"
                    disabled={signupBusy}
                    className="submit-btn"
                  >
                    {signupBusy
                      ? (otpSent ? "Verifying OTP..." : "Sending OTP...")
                      : (otpSent ? "Verify OTP & Create Account" : "Send Verification OTP")}
                  </motion.button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Social Login */}
          <motion.div
            className="social-login"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
          >
            <div className="auth-divider">
              <span>Or continue with</span>
            </div>
            <div className="social-buttons">
              <button className="social-btn google" onClick={() => loginWithGoogle()}>
                <FaGoogle /> Google
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

const AuthPageWrapper = () => (
  <GoogleOAuthProvider clientId="872496483778-e4ik5krnoa5sag4irt77fm5bf837r47p.apps.googleusercontent.com">
    <AuthPage />
  </GoogleOAuthProvider>
);

export default AuthPageWrapper;



