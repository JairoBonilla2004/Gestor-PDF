import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Roles, Sesion, SesionGuard, Usuario } from '../comun/seguridad';
import { TramitesService } from './tramites.service';

@Controller('api/tramites')
@UseGuards(SesionGuard)
@Roles('USUARIO')
export class TramitesController {
  constructor(private readonly s: TramitesService) {}
  @Get('supervision') @Roles('ADMIN') supervisar() { return this.s.supervisar(); }

  @Post() crear(@Usuario() u: Sesion, @Body() b: any) { return this.s.guardar(u, b); }
  @Get() listar(@Usuario() u: Sesion) { return this.s.listar(u); }
  @Get(':id') detalle(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.detalle(id, u.id); }
  @Put(':id') modificar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.s.guardar(u, b, id); }
  @Post(':id/iniciar') @HttpCode(200) iniciar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.iniciar(id, u); }
  @Post(':id/reenviar') @HttpCode(200) reenviar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.reenviar(id, u); }
  @Post(':id/cancelar') @HttpCode(200) cancelar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.cancelar(id, u); }
}
