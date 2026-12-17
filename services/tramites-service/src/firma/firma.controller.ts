import { Body, Controller, Get, Header, Headers, HttpCode, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FirmaService } from './firma.service';

// Solo para la foto de la firma manuscrita, en memoria. El .p12 se usa en el navegador y nunca llega aquí
const Archivo = () => UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }));
const TOKEN = 'x-enlace-token';

/** Sin sesión: la autorización es el enlace de un solo uso, que llega en una cabecera y no en la dirección. */
@Controller('api/firma')
export class FirmaController {
  constructor(private readonly s: FirmaService) {}
  @Get() @Header('Cache-Control', 'no-store') consultar(@Headers(TOKEN) t: string) { return this.s.consultar(t); }
  @Get('documento') @Header('Cache-Control', 'no-store')
  async documento(@Headers(TOKEN) t: string) { return new StreamableFile(await this.s.documento(t), { type: 'application/pdf' }); }
  @Post('rechazar') @HttpCode(200) rechazar(@Headers(TOKEN) t: string, @Body() b: any) { return this.s.rechazar(t, b?.motivo); }
  @Post('vista-previa') @HttpCode(200) @Archivo()
  vistaPrevia(@Headers(TOKEN) t: string, @UploadedFile() a?: Express.Multer.File) { return this.s.vistaPrevia(t, a?.buffer); }
  @Post('preparar') @HttpCode(200) preparar(@Headers(TOKEN) t: string, @Body() b: any) { return this.s.preparar(t, b?.certificados); }
  @Post('firmar') @HttpCode(200) @Archivo()
  firmar(@Headers(TOKEN) t: string, @Body() b: any, @UploadedFile() a?: Express.Multer.File) {
    // Un formulario con la foto, o un JSON con la firma hecha en el navegador
    return this.s.firmar(t, { acepta: String(b?.acepta) === 'true', declaraNoRevocado: String(b?.declaraNoRevocado) === 'true', foto: a?.buffer,
      certificado: typeof b?.firma === 'string' && typeof b?.fecha === 'string' ? { certificados: b.certificados, firma: b.firma, fecha: b.fecha } : undefined });
  }
}
