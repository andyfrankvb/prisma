import type { OpcionCaptura } from './types';
/** Los valores conservan los nombres usados en los diseños y capturas anteriores. */
export const DELEGACIONES_REPORTES: OpcionCaptura[] = [
  { valor: 'Othón P. Blanco', etiqueta: 'Chetumal (Othón P. Blanco)', alias: ['Chetumal', 'Othon P. Blanco'] },
  { valor: 'Benito Juárez', etiqueta: 'Cancún (Benito Juárez)', alias: ['Cancún', 'Cancun', 'Benito Juarez'] },
  { valor: 'Playa del Carmen', etiqueta: 'Playa del Carmen', alias: [] },
  { valor: 'Cozumel', etiqueta: 'Cozumel', alias: [] },
];
const estados = ['Aguascalientes','Baja California','Baja California Sur','Campeche','Coahuila','Colima','Chiapas','Chihuahua','CDMX','Durango','Guanajuato','Guerrero','Hidalgo','Jalisco','Estado de México','Michoacán','Morelos','Nayarit','Nuevo León','Oaxaca','Puebla','Querétaro','Quintana Roo','San Luis Potosí','Sinaloa','Sonora','Tabasco','Tamaulipas','Tlaxcala','Veracruz','Yucatán','Zacatecas','Otros'];
export const ESTADOS_REPORTES: OpcionCaptura[] = estados.map(valor => ({ valor, etiqueta: valor === 'CDMX' ? 'Ciudad de México' : valor,
  alias: valor === 'CDMX' ? ['Ciudad de México','Distrito Federal'] : valor === 'Estado de México' ? ['México'] : [] }));
export function resolverOpcion(valor: string, opciones: OpcionCaptura[]): string | undefined {
  const clave = (s: string) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
  return opciones.find(o => [o.valor, o.etiqueta, ...(o.alias || [])].some(v => clave(v) === clave(valor)))?.valor;
}
