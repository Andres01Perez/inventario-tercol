import React from 'react';
import AppLayout from '@/components/layout/AppLayout';
import MasterDataImport from '@/components/superadmin/MasterDataImport';
import CargaErpAviso from '@/components/erp/CargaErpAviso';

const ImportarMaestra: React.FC = () => {
  return (
    <AppLayout
      title="Importar Maestra"
      subtitle="Cargar inventario desde archivo"
      showBackButton={true}
      backPath="/dashboard"
    >
      <div className="space-y-4">
        <CargaErpAviso />
        <MasterDataImport />
      </div>
    </AppLayout>
  );
};

export default ImportarMaestra;
