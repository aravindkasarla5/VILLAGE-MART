import React, { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "./firebase";

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  role: "customer" | "shopkeeper" | "admin";
  phone?: string;
  photoUrl?: string;
  addresses?: string[];
  wishlist?: string[];
  isBlocked?: boolean;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  role: "customer" | "shopkeeper" | "admin" | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  role: null,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<"customer" | "shopkeeper" | "admin" | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      if (firebaseUser) {
        setUser(firebaseUser);
        const isBootstrapAdmin =
          firebaseUser.email?.toLowerCase() === "aravindkasarla5@gmail.com" &&
          firebaseUser.emailVerified === true;
        unsubProfile = onSnapshot(
          doc(db, "users", firebaseUser.uid),
          (snap) => {
            if (snap.exists()) {
              const data = snap.data() as UserProfile;
              const resolvedRole = isBootstrapAdmin ? "admin" : data.role;
              setProfile({ ...data, role: resolvedRole });
              setRole(resolvedRole);
            } else {
              setProfile(null);
              setRole(isBootstrapAdmin ? "admin" : null);
            }
            setLoading(false);
          },
          (err) => {
            console.error("Error listening to user profile:", err);
            setLoading(false);
          }
        );
      } else {
        setUser(null);
        setProfile(null);
        setRole(null);
        setLoading(false);
      }
    });

    return () => {
      unsubscribe();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, profile, role, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
