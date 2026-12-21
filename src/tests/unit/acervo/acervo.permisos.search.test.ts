import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { crearRouterBusquedasAcervo } from '../../../modules/acervo/acervo.search.routes';
import type { AcervoSearchRepository } from '../../../modules/acervo/acervo.search.types';

describe('errores de permisos en búsqueda de Acervo', () => {
  it('devuelve 503 y código 42501 al fallar SELECT, sin simular una búsqueda vacía', async () => {
    const denegar = async (): Promise<never> => { throw { code:'42501' }; };
    const repo: AcervoSearchRepository = {
      delegaciones: denegar, antecedentes: denegar, inmuebles: denegar, detalle: denegar,
    };
    const app = express();
    app.use('/acervo', crearRouterBusquedasAcervo(repo));
    app.use((error: {statusCode?:number;message:string}, _req:Request, res:Response, _next:NextFunction) => {
      res.status(error.statusCode ?? 500).json({message:error.message});
    });
    const respuesta = await request(app).get('/acervo/inmuebles?delegacion_id=1&propietario=Juan');
    expect(respuesta.status).toBe(503);
    expect(respuesta.body.message).toContain('42501');
    expect(respuesta.body).not.toHaveProperty('resultados');
  });
});
