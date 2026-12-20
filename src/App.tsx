import React from "react";
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { ToastProvider } from "./lib/ToastContext";
import { savePostLoginRedirect } from "./lib/pushNotificationService";
import ErrorBoundary from "./components/ErrorBoundary";
import Login from "./components/auth/Login";
import Signup from "./components/auth/Signup";
import CustomerDashboard, { PublicMarketHome } from "./components/customer/CustomerDashboard";
import ShopkeeperDashboard from "./components/shopkeeper/ShopkeeperDashboard";
import AdminDashboard from "./components/admin/AdminDashboard";
import Navbar from "./components/Navbar";
import PushNotificationBridge from "./components/PushNotificationBridge";
import KathaPaymentLinkPage from "./components/katha/KathaPaymentLinkPage";

const ProtectedRoute = ({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: string[];
}) => {
  const { user, profile, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-zinc-500 text-sm font-medium">
        Loading workspace...
      </div>
    );
  }
  if (!user) {
    savePostLoginRedirect(`${location.pathname}${location.search}`);
    return <Navigate to="/login" replace />;
  }
  if (profile?.isBlocked) {
    return (
      <div className="max-w-md mx-auto my-20 p-8 bg-white rounded-2xl border border-zinc-200 text-center">
        <h2 className="text-2xl font-bold text-zinc-900 mb-2">Account Suspended</h2>
        <p className="text-sm text-zinc-500">
          Your VillageMart account has been restricted by an administrator. Contact support for assistance.
        </p>
      </div>
    );
  }
  if (allowedRoles && (!role || !allowedRoles.includes(role))) return <Navigate to="/" replace />;

  return <>{children}</>;
};

const Home = () => {
  const { user, role, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-zinc-500 text-sm font-medium">
        Loading VillageMart...
      </div>
    );
  }
  if (!user) return <PublicMarketHome />;

  switch (role) {
    case "admin":
      return <Navigate to="/admin" replace />;
    case "shopkeeper":
      return <Navigate to="/shopkeeper" replace />;
    default:
      return <Navigate to="/customer" replace />;
  }
};

const AuthPublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-zinc-500 text-sm font-medium">
        Loading...
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <Router>
            <PushNotificationBridge />
            <div className="min-h-screen bg-[#f7f6f2] text-zinc-900 font-sans">
              <Navbar />
              <Routes>
                <Route path="/" element={<Home />} />
                <Route
                  path="/login"
                  element={
                    <AuthPublicRoute>
                      <Login />
                    </AuthPublicRoute>
                  }
                />
                <Route
                  path="/signup"
                  element={
                    <AuthPublicRoute>
                      <Signup />
                    </AuthPublicRoute>
                  }
                />
                <Route
                  path="/customer/*"
                  element={
                    <ProtectedRoute allowedRoles={["customer"]}>
                      <CustomerDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/shopkeeper/*"
                  element={
                    <ProtectedRoute allowedRoles={["shopkeeper"]}>
                      <ShopkeeperDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin/*"
                  element={
                    <ProtectedRoute allowedRoles={["admin"]}>
                      <AdminDashboard />
                    </ProtectedRoute>
                  }
                />
                <Route path="/katha-pay/:linkId" element={<KathaPaymentLinkPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </Router>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
