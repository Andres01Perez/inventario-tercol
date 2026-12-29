import React from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatImportErrorForCopy, type ImportErrorReport } from '@/lib/importErrors';

interface Props { report: ImportErrorReport; etapa: string }

/** Mismo diagnóstico detallado del cargador de ubicaciones, para las importaciones de proveedores. */
const ProvErrorPanel: React.FC<Props> = ({ report, etapa }) => {
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`Etapa: ${etapa}\n${formatImportErrorForCopy(report)}`);
      toast.success('Diagnóstico copiado');
    } catch {
      toast.error('No se pudo copiar');
    }
  };
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-2 text-sm">
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 mt-0.5 text-destructive shrink-0" />
        <div className="space-y-1 min-w-0">
          <p className="font-medium text-destructive">{report.title}</p>
          <p className="text-xs text-muted-foreground">Etapa: {etapa}</p>
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-foreground">{report.summary}</p>
      {report.action && <p className="text-muted-foreground"><strong>Qué hacer:</strong> {report.action}</p>}
      {report.items.length > 0 && (
        <ul className="list-disc pl-5 text-xs space-y-0.5 max-h-40 overflow-auto">
          {report.items.slice(0, 100).map((i, k) => <li key={k}>{i}</li>)}
          {report.items.length > 100 && <li>... y {report.items.length - 100} más</li>}
        </ul>
      )}
      {report.serverDetails.map((d, k) => <p key={k} className="text-xs whitespace-pre-wrap break-words text-muted-foreground">{d}</p>)}
      {report.technical.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Detalle técnico</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-muted-foreground">{report.technical.join('\n')}</pre>
        </details>
      )}
      <Button type="button" size="sm" variant="outline" onClick={copiar}><Copy className="h-3.5 w-3.5 mr-1" />Copiar diagnóstico</Button>
    </div>
  );
};

export default ProvErrorPanel;
