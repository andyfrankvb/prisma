import { describe, expect, it } from 'vitest';
import { clasificarCamposApi } from './campos-api';
import { filtrarTramites } from './TramiteBuscable';
import type { FormularioCaptura } from './types';
const formulario: FormularioCaptura = { id: 'ciudadano', nombre: 'Prueba', clase: 'manual', nota: '', campos: [
  { clave: 'usuarios', etiqueta: 'Usuarios', tipo: 'entero', maximo: 9999999 },
  { clave: 'tramites', etiqueta: 'Top', tipo: 'tabla', filas: 5, columnas: [] },
] };
describe('Aplicación explícita de cifras a los campos', () => {
  it('rellena un vacío y exige confirmación para un número escrito, incluido cero', () => {
    const propuesta = [{ campo: 'usuarios', valor: '19555' }];
    expect(clasificarCamposApi({ usuarios: '' }, formulario, propuesta).vacios).toHaveLength(1);
    for (const valor of ['0', '19612']) {
      const c = clasificarCamposApi({ usuarios: valor }, formulario, propuesta);
      expect(c.vacios).toHaveLength(0); expect(c.conflictos).toEqual([{ campo: 'usuarios', etiqueta: 'Usuarios', anterior: valor, valor: '19555' }]);
    }
    expect(clasificarCamposApi({ usuarios: '19555' }, formulario, propuesta)).toEqual({ vacios: [], conflictos: [] });
  });
  it('ignora claves desconocidas, tablas, duplicados y valores vacíos sin mutar la captura', () => {
    const captura = { usuarios: '19612' };
    const r = clasificarCamposApi(captura, formulario, [{ campo: 'ajeno', valor: '2' }, { campo: 'tramites', valor: '2' }, { campo: 'usuarios', valor: '' }, { campo: 'usuarios', valor: '19555' }, { campo: 'usuarios', valor: '4' }]);
    expect(r.conflictos).toHaveLength(1); expect(r.vacios).toHaveLength(0); expect(captura).toEqual({ usuarios: '19612' });
  });
});
describe('Búsqueda de trámites', () => {
  const opciones = ['Inscripción de hipoteca', 'Cancelación de gravamen', 'Certificado de gravamen'];
  it('filtra por palabras sin acentos ni mayúsculas y prioriza el inicio', () => {
    expect(filtrarTramites('CANCELACION', opciones)).toEqual(['Cancelación de gravamen']);
    expect(filtrarTramites('gravamen cert', opciones)).toEqual(['Certificado de gravamen']);
    expect(filtrarTramites('inexistente', opciones)).toEqual([]);
    expect(filtrarTramites('', opciones)).toHaveLength(3);
    expect(opciones[0]).toBe('Inscripción de hipoteca');
  });
});
