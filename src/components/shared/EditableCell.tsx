import React, { useState, useRef, useEffect } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useSoloLectura } from '@/components/shared/SoloLectura';

interface EditableCellProps {
  value: string | number | null | undefined;
  onSave: (value: string) => Promise<void>;
  type?: 'text' | 'number';
  className?: string;
  placeholder?: string;
  /** Cómo se muestra el valor cuando no se está editando (al editar se ve el valor completo). */
  formato?: (value: string | number) => string;
}

const EditableCell: React.FC<EditableCellProps> = ({
  value,
  onSave,
  type = 'text',
  className,
  placeholder = 'Vacío',
  formato,
}) => {
  // En solo lectura (inventario histórico o modo "Ver como") la celda no se puede editar.
  const { bloqueado, motivo } = useSoloLectura();
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(String(value ?? ''));
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  useEffect(() => {
    setEditValue(String(value ?? ''));
  }, [value]);

  const handleDoubleClick = () => {
    if (bloqueado) return;
    setIsEditing(true);
    setEditValue(String(value ?? ''));
  };

  const handleSave = async () => {
    if (editValue === String(value ?? '')) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    try {
      await onSave(editValue);
      setIsEditing(false);
    } catch (error) {
      console.error('Error saving:', error);
    } finally {
      setIsSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSave();
    } else if (e.key === 'Escape') {
      setEditValue(String(value ?? ''));
      setIsEditing(false);
    }
  };

  const handleBlur = () => {
    handleSave();
  };

  if (isEditing) {
    return (
      <Input
        ref={inputRef}
        type={type}
        value={editValue}
        onChange={(e) => setEditValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        disabled={isSaving}
        className={cn('h-8 text-sm', className)}
      />
    );
  }

  const displayValue = value ?? '';
  const isEmpty = displayValue === '' || displayValue === null || displayValue === undefined;

  return (
    <div
      onDoubleClick={handleDoubleClick}
      className={cn(
        'px-2 py-1 rounded min-h-[32px] flex items-center transition-colors',
        bloqueado ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-muted/50',
        isEmpty && 'text-muted-foreground italic',
        className
      )}
      title={bloqueado ? motivo : 'Doble clic para editar'}
    >
      {isEmpty ? placeholder : formato ? formato(displayValue) : String(displayValue)}
    </div>
  );
};

export default EditableCell;
