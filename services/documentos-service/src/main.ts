import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Almacen } from './almacen/almacen.service';
import { Db } from './comun/db';
import { FiltroErrores } from './comun/errores';
import { DocumentosController, InternoController } from './documentos/documentos.controller';
import { DocumentosService } from './documentos/documentos.service';

@Controller('salud')
class SaludController { @Get() salud() { return { estado: 'ok' }; } }

@Module({ controllers: [SaludController, DocumentosController, InternoController], providers: [Db, Almacen, DocumentosService] })
class AppModule {}

async function iniciar() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new FiltroErrores(app.get(Db)));
  app.enableShutdownHooks();
  await app.listen(3002);
}
void iniciar();
