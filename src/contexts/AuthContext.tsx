import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useQueryClient } from '@tanstack/react-query';
import { setVerComoActivo } from '@/lib/verComoFetch';
import type { RolVerComo } from '@/lib/verComo';
import { verComoExigeUsuario } from '@/lib/accesoRol';

export type AppRole = 'superadmin' | 'admin_mp' | 'admin_pp' | 'supervisor' | 'visualizador' | 'lider_proveedores' | null;

interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  created_at: string;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: AppRole;
  loading: boolean;
  roleLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshUserData: () => Promise<void>;
  /** Usuario, rol y perfil reales de la sesión (no cambian en modo "Ver como"). */
  realUser: User | null;
  realRole: AppRole;
  realProfile: Profile | null;
  /** Rol y usuario con los que se pinta la app (iguales a `role` y `user.id`). */
  effectiveRole: AppRole;
  effectiveUserId: string | null;
  actorId: string | null;
  /** Modo "Ver como" del superadmin: solo lectura, vive en memoria (recargar lo termina). */
  verComo: VerComo | null;
  soloLectura: boolean;
  iniciarVerComo: (rol: RolVerComo, usuario?: { id: string; full_name: string | null; email: string | null } | null) => Promise<void>;
  salirVerComo: () => Promise<void>;
}

export interface VerComo {
  rol: RolVerComo;
  userId: string | null;
  nombre: string | null;
  email: string | null;
}

const VER_COMO_PENDIENTE = 'tercol.ver_como.pendiente';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole>(null);
  const [loading, setLoading] = useState(true);
  const [roleLoading, setRoleLoading] = useState(true);
  const [verComo, setVerComo] = useState<VerComo | null>(null);
  
  // Track current user ID to prevent race conditions
  const currentUserIdRef = useRef<string | null>(null);
  // Track if initial auth has been completed to prevent duplicate fetches
  const initializedRef = useRef(false);
  const queryClientRef = useRef<ReturnType<typeof useQueryClient> | null>(null);

  // Get queryClient safely (will be set when component mounts inside QueryClientProvider)
  try {
    queryClientRef.current = useQueryClient();
  } catch {
    // QueryClient not available yet, will be set later
  }

  const clearAllCaches = useCallback(() => {
    if (queryClientRef.current) {
      queryClientRef.current.clear();
    }
    // Clear role cache on logout
    setVerComoActivo(false);
    setVerComo(null);
    sessionStorage.removeItem('cached_role');
    sessionStorage.removeItem('cached_user_id');
  }, []);

  const fetchUserData = useCallback(async (userId: string) => {
    // Prevent stale updates if user changed
    if (currentUserIdRef.current !== userId) {
      return;
    }

    setRoleLoading(true);

    try {
      // Fetch profile and role in parallel for better performance
      const [profileResult, roleResult] = await Promise.all([
        supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle(),
        supabase
          .rpc('get_user_role', { _user_id: userId })
      ]);

      // Check again if user is still the same
      if (currentUserIdRef.current !== userId) {
        return;
      }

      // Handle profile
      if (profileResult.error) {
        console.error('Error fetching profile:', profileResult.error);
      } else {
        setProfile(profileResult.data);
      }

      // Handle role
      if (roleResult.error) {
        console.error('Error fetching role:', roleResult.error);
        setRole(null);
        sessionStorage.removeItem('cached_role');
        sessionStorage.removeItem('cached_user_id');
      } else {
        // roleData can be 'superadmin' | 'admin' | 'admin_mp' | 'admin_pp' | 'supervisor' | null
        const roleData = roleResult.data;
        setRole(roleData as AppRole);
        // Cache role for faster reloads
        if (roleData) {
          sessionStorage.setItem('cached_role', roleData);
          sessionStorage.setItem('cached_user_id', userId);
        }
      }
    } catch (error) {
      console.error('Error fetching user data:', error);
    } finally {
      if (currentUserIdRef.current === userId) {
        setRoleLoading(false);
      }
    }
  }, []);

  const refreshUserData = useCallback(async () => {
    if (user) {
      await fetchUserData(user.id);
    }
  }, [user, fetchUserData]);

  useEffect(() => {
    let isMounted = true;

    // Try to restore cached role for instant UI while fetching fresh data
    const cachedRole = sessionStorage.getItem('cached_role');
    const cachedUserId = sessionStorage.getItem('cached_user_id');

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, newSession) => {
        if (!isMounted) return;

        const newUserId = newSession?.user?.id ?? null;
        const previousUserId = currentUserIdRef.current;

        // Update session and user synchronously
        setSession(newSession);
        setUser(newSession?.user ?? null);

        // Handle user changes
        if (event === 'SIGNED_OUT') {
          currentUserIdRef.current = null;
          initializedRef.current = false;
          setProfile(null);
          setRole(null);
          setLoading(false);
          setRoleLoading(false);
          // Clear all cached data on logout
          clearAllCaches();
          return;
        }

        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          // If user changed, clear cache to prevent data leakage
          if (previousUserId && previousUserId !== newUserId) {
            clearAllCaches();
            initializedRef.current = false;
          }
        }

        // Defer Supabase calls with setTimeout to prevent deadlocks
        if (newSession?.user) {
          currentUserIdRef.current = newSession.user.id;
          
          // Only fetch if not already initialized (prevents double fetch)
          if (!initializedRef.current) {
            initializedRef.current = true;
            setTimeout(() => {
              if (isMounted && currentUserIdRef.current === newSession.user.id) {
                fetchUserData(newSession.user.id).finally(() => {
                  if (isMounted) setLoading(false);
                });
              }
            }, 0);
          }
        } else {
          currentUserIdRef.current = null;
          setProfile(null);
          setRole(null);
          setLoading(false);
          setRoleLoading(false);
        }
      }
    );

    // THEN check for existing session
    const initializeAuth = async () => {
      try {
        const { data: { session: existingSession } } = await supabase.auth.getSession();
        
        if (!isMounted) return;
        
        setSession(existingSession);
        setUser(existingSession?.user ?? null);
        
        if (existingSession?.user) {
          currentUserIdRef.current = existingSession.user.id;
          
          // Apply cached role immediately if user matches (for faster UX)
          if (cachedRole && cachedUserId === existingSession.user.id) {
            setRole(cachedRole as AppRole);
            setRoleLoading(false);
          }
          
          // Mark as initialized to prevent onAuthStateChange from double-fetching
          initializedRef.current = true;
          await fetchUserData(existingSession.user.id);
        } else {
          setRoleLoading(false);
        }
      } catch (error) {
        console.error('Error initializing auth:', error);
        setRoleLoading(false);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    initializeAuth();

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [fetchUserData, clearAllCaches]);

  const signIn = async (email: string, password: string) => {
    // Reset initialized flag to allow fresh fetch on sign in
    initializedRef.current = false;
    setRoleLoading(true);
    
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const redirectUrl = `${window.location.origin}/`;
    
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
        },
      },
    });
    return { error };
  };

  const signOut = async () => {
    // Clear cache BEFORE signing out to ensure clean state
    clearAllCaches();
    initializedRef.current = false;
    
    await supabase.auth.signOut();
    
    // Reset all state
    currentUserIdRef.current = null;
    setUser(null);
    setSession(null);
    setProfile(null);
    setRole(null);
  };

  // ----- Modo "Ver como" -----
  const registrarVerComo = useCallback(async (evento: 'inicio' | 'fin', v: VerComo, nota?: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).rpc('ver_como_registrar', {
      _evento: evento, _rol: v.rol, _usuario: v.userId, _nota: nota ?? null,
    });
    if (error) throw new Error(error.message);
  }, []);

  const iniciarVerComo = useCallback<AuthContextType['iniciarVerComo']>(async (rol, usuario) => {
    if (role !== 'superadmin') throw new Error('Solo el superadmin puede usar Ver como');
    if (verComoExigeUsuario(rol) && !usuario) throw new Error('Elige el líder que quieres ver');
    const v: VerComo = { rol, userId: usuario?.id ?? null, nombre: usuario?.full_name ?? null, email: usuario?.email ?? null };
    await registrarVerComo('inicio', v); // antes de activar el candado
    try { sessionStorage.setItem(VER_COMO_PENDIENTE, JSON.stringify(v)); } catch { /* sin almacenamiento */ }
    setVerComoActivo(true);
    queryClientRef.current?.clear();
    setVerComo(v);
  }, [role, registrarVerComo]);

  const salirVerComo = useCallback(async () => {
    const v = verComo;
    setVerComoActivo(false);
    queryClientRef.current?.clear();
    setVerComo(null);
    try { sessionStorage.removeItem(VER_COMO_PENDIENTE); } catch { /* sin almacenamiento */ }
    if (v) {
      try { await registrarVerComo('fin', v); } catch (e) { console.error('No se pudo registrar el fin de Ver como', e); }
    }
  }, [verComo, registrarVerComo]);

  // Si la página se recargó en modo "Ver como", el modo ya terminó: se registra el fin.
  useEffect(() => {
    if (role !== 'superadmin' || verComo) return;
    let pendiente: string | null = null;
    try { pendiente = sessionStorage.getItem(VER_COMO_PENDIENTE); } catch { /* sin almacenamiento */ }
    if (!pendiente) return;
    try { sessionStorage.removeItem(VER_COMO_PENDIENTE); } catch { /* sin almacenamiento */ }
    try {
      registrarVerComo('fin', JSON.parse(pendiente) as VerComo, 'por recarga').catch(() => undefined);
    } catch { /* dato ilegible */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const enVerComo = !!verComo && role === 'superadmin';
  const effectiveRole: AppRole = enVerComo ? verComo!.rol : role;
  const effectiveUserId = enVerComo && verComo!.userId ? verComo!.userId : user?.id ?? null;
  const effectiveUser = React.useMemo<User | null>(
    () => (user && enVerComo && verComo!.userId ? ({ ...user, id: verComo!.userId, email: verComo!.email ?? undefined } as User) : user),
    [user, enVerComo, verComo],
  );
  const effectiveProfile = React.useMemo<Profile | null>(
    () => (profile && enVerComo && verComo!.userId
      ? { ...profile, id: verComo!.userId, full_name: verComo!.nombre, email: verComo!.email }
      : profile),
    [profile, enVerComo, verComo],
  );

  const value = {
    user: effectiveUser,
    session,
    profile: effectiveProfile,
    role: effectiveRole,
    realUser: user,
    realRole: role,
    realProfile: profile,
    effectiveRole,
    effectiveUserId,
    actorId: effectiveUserId,
    verComo: enVerComo ? verComo : null,
    soloLectura: enVerComo,
    iniciarVerComo,
    salirVerComo,
    loading,
    roleLoading,
    signIn,
    signUp,
    signOut,
    refreshUserData,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
