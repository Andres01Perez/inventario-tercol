// @ts-ignore Bun provides the test runner
import { describe, expect, it } from 'bun:test';
import { bodegasSinUbicacion, erpPorBodega, referenciaEnBodega } from './bodegaAuditoria';

const mp = { material_type: 'MP', control: '1', cant_alm_mp: 796.15, cant_pld: 2.66, cant_plr: 0 };
const ppAmbos = { material_type: 'PP', control: '🔒', cant_alm_pp: 13903, cant_pld: 0, cant_plr: 723 };
const ppSoloAlm = { material_type: 'PP', control: '🔒', cant_alm_pp: 500, cant_pld: 0, cant_plr: 0 };
const ppSoloPl = { material_type: 'PP', control: '🔒', cant_alm_pp: 0, cant_pld: 40, cant_plr: 0 };
const ppSinCtl = { material_type: 'PP', control: null, cant_alm_pp: 5, cant_pld: 3, cant_plr: 2 };

describe('ERP por bodega de auditoría', () => {
  it('MP: Almacén = Cant.Alm; Planta = PLd + PLr', () => {
    expect(erpPorBodega(mp, 'almacen')).toBe(796.15);
    expect(erpPorBodega(mp, 'planta')).toBe(2.66);
  });
  it('PP con Control con saldo en ambos lados reparte como la MP', () => {
    expect(erpPorBodega(ppAmbos, 'almacen')).toBe(13903);
    expect(erpPorBodega(ppAmbos, 'planta')).toBe(723);
  });
  it('PP con Control solo en Almacén o solo en Planta', () => {
    expect([erpPorBodega(ppSoloAlm, 'almacen'), erpPorBodega(ppSoloAlm, 'planta')]).toEqual([500, 0]);
    expect([erpPorBodega(ppSoloPl, 'almacen'), erpPorBodega(ppSoloPl, 'planta')]).toEqual([0, 40]);
  });
  it('PP sin Control lleva todo a Planta', () => {
    expect(erpPorBodega(ppSinCtl, 'almacen')).toBe(0);
    expect(erpPorBodega(ppSinCtl, 'planta')).toBe(10);
  });
  it('regla anterior (inventario cerrado): la PP con Control lleva todo a Almacén', () => {
    expect(erpPorBodega(ppAmbos, 'almacen', 1)).toBe(14626);
    expect(erpPorBodega(ppAmbos, 'planta', 1)).toBe(0);
    expect(erpPorBodega(mp, 'planta', 1)).toBe(2.66);
    expect(erpPorBodega(ppSinCtl, 'planta', 1)).toBe(10);
  });
  it('la suma de las dos bodegas no cambia con la regla', () => {
    for (const m of [mp, ppAmbos, ppSoloAlm, ppSoloPl, ppSinCtl]) {
      expect(erpPorBodega(m, 'almacen') + erpPorBodega(m, 'planta')).toBeCloseTo(erpPorBodega(m, 'almacen', 1) + erpPorBodega(m, 'planta', 1), 6);
    }
  });
  it('PP con Control puede ubicarse en ambas bodegas; PP sin Control solo en Planta', () => {
    expect(referenciaEnBodega('PP', '🔒', 'planta')).toBe(true);
    expect(referenciaEnBodega('PP', '🔒', 'almacen')).toBe(true);
    expect(referenciaEnBodega('PP', null, 'almacen')).toBe(false);
  });
});

describe('saldo ERP sin ubicación por bodega', () => {
  it('con ubicación solo en Almacén, la PP con Control queda sin ubicación en Planta', () => {
    expect(bodegasSinUbicacion(ppAmbos, ['almacen'])).toEqual(['planta']);
  });
  it('sin ninguna ubicación cuenta en las dos bodegas donde tiene saldo', () => {
    expect(bodegasSinUbicacion(ppAmbos, [])).toEqual(['almacen', 'planta']);
    expect(bodegasSinUbicacion(mp, [])).toEqual(['almacen', 'planta']);
  });
  it('ubicada en ambas no cuenta', () => {
    expect(bodegasSinUbicacion(ppAmbos, ['almacen', 'planta'])).toEqual([]);
  });
  it('sin saldo en una bodega no se exige ubicación allí', () => {
    expect(bodegasSinUbicacion(ppSoloPl, [])).toEqual(['planta']);
    expect(bodegasSinUbicacion(ppSinCtl, [])).toEqual(['planta']);
    expect(bodegasSinUbicacion(ppSoloAlm, ['almacen'])).toEqual([]);
  });
});
