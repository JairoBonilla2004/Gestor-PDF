import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Db } from './comun/db';
import { DocumentosCliente } from './comun/documentos.cliente';
import { FiltroErrores } from './comun/errores';
import { FirmaController } from './firma/firma.controller';
import { FirmaService } from './firma/firma.service';
import { NotificacionesService } from './notificaciones/notificaciones.service';
import { ParametrosController, ParametrosInternoController, ParametrosService } from './parametros/parametros';
import { TramitesController } from './tramites/tramites.controller';
import { TramitesService } from './tramites/tramites.service';

@Controller('salud')
class SaludController { @Get() salud() { return { estado: 'ok' }; } }

@Module({
  controllers: [SaludController, TramitesController, FirmaController, ParametrosController, ParametrosInternoController],
  providers: [Db, DocumentosCliente, NotificacionesService, ParametrosService, TramitesService, FirmaService],
})
class AppModule {}

async function iniciar() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new FiltroErrores(app.get(Db)));
  app.enableShutdownHooks();
  await app.listen(3001);
}
void iniciar();
