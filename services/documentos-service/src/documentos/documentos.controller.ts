import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ErrorNegocio } from '../comun/errores';
import { InternoGuard, Roles, Sesion, SesionGuard, Usuario } from '../comun/seguridad';
import { limpiarFirma } from '../firma/manuscrita';
import { Nivel } from '../pdf/herramientas';
import { DocumentosService } from './documentos.service';

// Sin "dest": multer conserva los archivos en memoria y no los escribe en disco
const Archivo = (campo: string, mb: number) => UseInterceptors(FileInterceptor(campo, { limits: { fileSize: mb * 1024 * 1024, files: 1 } }));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mal = (m: string) => new ErrorNegocio(400, 'DATOS_INVALIDOS', m);
const uuid = (v: unknown) => { if (typeof v !== 'string' || !UUID.test(v)) throw mal('Seleccione un documento'); return v; };
const nivel = (v: unknown) => { if (v !== 'baja' && v !== 'media' && v !== 'alta') throw mal('Elija un nivel de compresión'); return v as Nivel; };
const clave = (v: unknown) => {
  if (typeof v !== 'string' || !/^[\x21-\x7e]{6,60}$/.test(v)) throw mal('La contraseña debe tener entre 6 y 60 caracteres, sin espacios ni tildes');
  return v;
};
const archivo = (nombre: string, datos: Buffer) => new StreamableFile(datos, { type: 'application/pdf',
  disposition: `attachment; filename="documento.pdf"; filename*=UTF-8''${encodeURIComponent(nombre)}` });

/** El Administrador no tiene acceso a ninguna ruta de documentos (RNF-06). */
@Controller('api/documentos')
@UseGuards(SesionGuard)
@Roles('USUARIO')
export class DocumentosController {
  constructor(private readonly s: DocumentosService) {}

  @Post() @Archivo('archivo', 20)
  subir(@Usuario() u: Sesion, @UploadedFile() a: Express.Multer.File) { return this.s.subir(u.id, a); }
  @Get() listar(@Usuario() u: Sesion) { return this.s.listar(u.id); }

  @Post('herramientas/unir')
  unir(@Usuario() u: Sesion, @Body() b: any) {
    if (!Array.isArray(b?.ids)) throw mal('Seleccione los documentos');
    return this.s.unir(u.id, b.ids.map(uuid));
  }
  @Post('herramientas/extraer') extraer(@Usuario() u: Sesion, @Body() b: any) { return this.s.extraer(u.id, uuid(b?.id), String(b?.rango ?? '')); }
  @Post('herramientas/comprimir') comprimir(@Usuario() u: Sesion, @Body() b: any) { return this.s.comprimir(u.id, uuid(b?.id), nivel(b?.nivel)); }
  @Post('herramientas/proteger') proteger(@Usuario() u: Sesion, @Body() b: any) { return this.s.proteger(u.id, uuid(b?.id), clave(b?.clave)); }

  @Get(':id') detalle(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.detalle(id, u.id); }
  @Get(':id/contenido') @Header('Cache-Control', 'no-store')
  async contenido(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.s.contenido(id, u.id);
    return archivo(r.nombre, r.datos);
  }
  @Get(':id/derivadas') derivadas(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string) { return this.s.derivadas(u.id, id); }
  @Post(':id/derivada')
  derivar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body() b: any) {
    switch (b?.operacion) {
      case 'copia': return this.s.derivar(u.id, id, { operacion: 'copia' });
      case 'comprimir': return this.s.derivar(u.id, id, { operacion: 'comprimir', nivel: nivel(b.nivel) });
      case 'anexar': return this.s.derivar(u.id, id, { operacion: 'anexar', anexoId: uuid(b.anexoId) });
      case 'proteger': return this.s.derivar(u.id, id, { operacion: 'proteger', clave: clave(b.clave) });
      default: throw mal('Elija qué ajuste necesita');
    }
  }
  @Post(':id/verificar') @HttpCode(200) @Archivo('archivo', 30)
  verificar(@Usuario() u: Sesion, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() a?: Express.Multer.File) { return this.s.verificar(u.id, id, a); }
}

@Controller('interno')
@UseGuards(InternoGuard)
export class InternoController {
  constructor(private readonly s: DocumentosService) {}

  @Post('documentos/:id/bloquear') bloquear(@Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.s.bloquear(id, b); }
  @Get('documentos/:id/de/:propietario')
  detalle(@Param('id', ParseUUIDPipe) id: string, @Param('propietario', ParseUUIDPipe) p: string) { return this.s.detalle(id, p); }

  @Get('tramites/:id/contenido')
  async contenido(@Param('id', ParseUUIDPipe) id: string) { return archivo('documento.pdf', await this.s.contenidoTramite(id)); }
  @Post('tramites/:id/preparar-p12') @HttpCode(200)
  prepararP12(@Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.s.prepararP12(id, Number(b?.orden), b?.certificados); }
  @Post('tramites/:id/firmar-p12')
  p12(@Param('id', ParseUUIDPipe) id: string, @Body() b: any) { return this.s.firmarP12(id, Number(b?.orden), b ?? {}); }
  @Post('tramites/:id/firmar-manuscrita') @Archivo('foto', 10)
  manuscrita(@Param('id', ParseUUIDPipe) id: string, @Body() b: any, @UploadedFile() a: Express.Multer.File) {
    return this.s.firmarManuscrita(id, Number(b.orden), a.buffer);
  }
  @Post('limpiar-firma') @HttpCode(200) @Archivo('foto', 10)
  async limpiar(@UploadedFile() a: Express.Multer.File) { return { png: (await limpiarFirma(a.buffer)).toString('base64') }; }
  @Post('tramites/:id/concluir') concluir(@Param('id', ParseUUIDPipe) id: string) { return this.s.concluir(id); }
}
