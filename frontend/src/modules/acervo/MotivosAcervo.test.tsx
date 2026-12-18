import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { agruparMotivos, superficieFicha, TerminoResaltado, TerminosResaltados } from './MotivosAcervo';

describe('presentación breve de coincidencias', () => {
  it('resalta varios criterios y mantiene los valores como texto seguro', () => {
    const html=renderToStaticMarkup(<TerminosResaltados texto={'DÁVID en interior 123 <img src=x>'} terminos={['david','123']}/>);
    expect(html).toContain('<mark>DÁVID</mark>');
    expect(html).toContain('<mark>123</mark>');
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('<img');
  });
  it('agrupa alias repetidos y omite identificadores internos en la ficha', () => {
    const motivos = [
      {campo:'inmueble.colindancias',criterio:'123',fragmento:'Interior 123'},
      {campo:'inmobiliario.medcol',criterio:'123',fragmento:'Interior 123'},
      {campo:'actos.folio_id',criterio:'123',fragmento:'123'},
      {campo:'antecedentes.inscripcion',criterio:'123',fragmento:'123'},
    ];
    expect(agruparMotivos(motivos).map(m=>m.etiqueta)).toEqual(['Colindancias','Inscripción']);
    expect(agruparMotivos(motivos,true)).toHaveLength(3);
  });
  it('prioriza el interior 123 y conserva la unidad disponible', () => {
    expect(superficieFicha('1,212.50','m²')).toBe('1,212.50 m²');
    expect(superficieFicha('2875,8625','ha')).toBe('2,875.8625 ha');
    expect(superficieFicha('128',null)).toBe('128');
    expect(agruparMotivos([
      {campo:'actos.estatus',fragmento:'123'}, {campo:'inmobiliario.num_int',fragmento:'123'}
    ])[0].etiqueta).toBe('Número interior');
  });
  it('resalta texto literal con tildes conservando el fragmento original', () => {
    expect(renderToStaticMarkup(<TerminoResaltado texto="Norte con Juán Pérez" termino="juan perez"/>))
      .toContain('<mark>Juán Pérez</mark>');
    expect(renderToStaticMarkup(<TerminoResaltado texto="Interior 1234" termino="123"/>))
      .toContain('<mark>123</mark>4');
    expect(renderToStaticMarkup(<TerminoResaltado texto="Literal .*" termino=".*"/>))
      .toContain('<mark>.*</mark>');
  });
});
