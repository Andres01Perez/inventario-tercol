import React from 'react';
import AppLayout from '@/components/layout/AppLayout';
import ReadOnlyBanner from '@/components/shared/ReadOnlyBanner';
import AuditoriaProvTable from '@/components/proveedores/AuditoriaProvTable';

const AuditoriaProveedores: React.FC = () => (
  <AppLayout
    title="Auditoría Proveedores"
    subtitle="MP y PP en poder de proveedores: conteos, validación y descuadre"
    showBackButton
    backPath="/dashboard"
    fullWidth
  >
    <div className="space-y-4">
      <ReadOnlyBanner />
      <AuditoriaProvTable />
    </div>
  </AppLayout>
);

export default AuditoriaProveedores;
