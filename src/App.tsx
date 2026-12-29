import UbicacionesResponsables from './pages/admin/UbicacionesResponsables';
import ProveedoresZona from './pages/superadmin/ProveedoresZona';
import React from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { InventoryProvider } from "@/contexts/InventoryContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import NotFound from "./pages/NotFound";
import GestionOperativa from "./pages/GestionOperativa";
import ConteoRound from "./pages/ConteoRound";
import InventarioMP from "./pages/superadmin/InventarioMP";
import InventarioPP from "./pages/superadmin/InventarioPP";
import Usuarios from "./pages/superadmin/Usuarios";
import ImportarMaestra from "./pages/superadmin/ImportarMaestra";
import CargaErp from "./pages/superadmin/CargaErp";
import Criticos from "./pages/superadmin/Criticos";
import AuditoriaAlmacen from "./pages/superadmin/AuditoriaAlmacen";
import AuditoriaPlanta from "./pages/superadmin/AuditoriaPlanta";
import DashboardAuditoria from "./pages/superadmin/DashboardAuditoria";
import AuditoriaPT from "./pages/superadmin/AuditoriaPT";
import UbicacionesDuplicadas from "./pages/superadmin/UbicacionesDuplicadas";
import ExportarConteos from "./pages/superadmin/ExportarConteos";
import ImpresionMasiva from "./pages/superadmin/ImpresionMasiva";
import MaestraPT from "./pages/pt/MaestraPT";
import ConteoRoundPT from "./pages/pt/ConteoRoundPT";
import AuditoriaProveedores from "./pages/superadmin/AuditoriaProveedores";
import ConteoProveedores from "./pages/proveedores/ConteoProveedores";


// Configure QueryClient with proper defaults for multi-user isolation
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 10, // 10 minutes (garbage collection)
      refetchOnWindowFocus: false, // Prevent unnecessary refetches
      retry: 1, // Only retry once on failure
    },
  },
});

const App: React.FC = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <InventoryProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/auth" replace />} />
            <Route path="/auth" element={<Auth />} />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              }
            />
            {/* Shared Routes */}
            <Route
              path="/gestion-operativa"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp', 'supervisor']}>
                  <GestionOperativa />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gestion-operativa/conteo/:round"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp', 'supervisor']}>
                  <ConteoRound />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gestion-operativa/pt/conteo/:round"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp', 'supervisor']}>
                  <ConteoRoundPT />
                </ProtectedRoute>
              }
            />

            {/* Superadmin Routes */}
            <Route
              path="/superadmin/inventario-mp"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <InventarioMP />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/inventario-pp"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <InventarioPP />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/usuarios"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <Usuarios />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/importar"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <ImportarMaestra />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/carga-erp"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <CargaErp />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/criticos"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <Criticos />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/dashboard"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'visualizador']}>
                  <DashboardAuditoria />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/almacen"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'visualizador']}>
                  <AuditoriaAlmacen />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/planta"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'visualizador']}>
                  <AuditoriaPlanta />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/pt"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'visualizador']}>
                  <AuditoriaPT />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/duplicadas"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <UbicacionesDuplicadas />
                </ProtectedRoute>
              }
            />

            <Route
              path="/superadmin/exportar-conteos"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <ExportarConteos />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/impresion-masiva"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp']}>
                  <ImpresionMasiva />
                </ProtectedRoute>
              }
            />
            {/* Admin Routes */}
            <Route
              path="/admin/ubicaciones"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp']}>
                  <UbicacionesResponsables />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/gestion-ubicacion"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp']}>
                  <Navigate to="/admin/ubicaciones?tab=ubicaciones" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/gestion-responsables"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp']}>
                  <Navigate to="/admin/ubicaciones?tab=responsables" replace />
                </ProtectedRoute>
              }
            />
            {/* Producto Terminado (PT) */}
            <Route
              path="/pt/maestra"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <MaestraPT />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pt/ubicaciones"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <Navigate to="/admin/ubicaciones?tab=pt" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pt/responsables"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <Navigate to="/admin/ubicaciones?tab=pt" replace />
                </ProtectedRoute>
              }
            />
            {/* Zona Proveedores */}
            <Route
              path="/superadmin/proveedores"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <ProveedoresZona />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/inventario-proveedores"
              element={
                <ProtectedRoute allowedRoles={['superadmin']}>
                  <Navigate to="/superadmin/proveedores?tab=inventario" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="/superadmin/auditoria/proveedores"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'visualizador']}>
                  <AuditoriaProveedores />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gestion-operativa/proveedores"
              element={
                <ProtectedRoute allowedRoles={['superadmin', 'admin_mp', 'admin_pp', 'supervisor']}>
                  <ConteoProveedores />
                </ProtectedRoute>
              }
            />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
      </InventoryProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
