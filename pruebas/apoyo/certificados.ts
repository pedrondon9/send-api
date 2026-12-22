import 'reflect-metadata';
import { randomBytes, webcrypto } from 'node:crypto';
import {
  BasicConstraintsExtension,
  SubjectAlternativeNameExtension,
  X509CertificateGenerator,
} from '@peculiar/x509';

const ALGORITMO = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const UN_DIA_MS = 86_400_000;

function comunes() {
  return {
    serialNumber: `01${randomBytes(8).toString('hex')}`,
    notBefore: new Date(Date.now() - UN_DIA_MS),
    notAfter: new Date(Date.now() + UN_DIA_MS),
    signingAlgorithm: ALGORITMO,
  };
}

/** Una CA de usar y tirar, y un certificado suyo para el servidor `nombre`. */
export async function crearCertificados(nombre: string) {
  const { subtle } = webcrypto;
  const clavesCa = await subtle.generateKey(ALGORITMO, true, ['sign', 'verify']);
  const ca = await X509CertificateGenerator.createSelfSigned({
    ...comunes(),
    name: 'CN=CA de pruebas',
    keys: clavesCa,
    extensions: [new BasicConstraintsExtension(true, undefined, true)],
  });
  const claves = await subtle.generateKey(ALGORITMO, true, ['sign', 'verify']);
  const servidor = await X509CertificateGenerator.create({
    ...comunes(),
    subject: `CN=${nombre}`,
    issuer: ca.subject,
    publicKey: claves.publicKey,
    signingKey: clavesCa.privateKey,
    extensions: [new SubjectAlternativeNameExtension([{ type: 'dns', value: nombre }])],
  });
  const clave = Buffer.from(await subtle.exportKey('pkcs8', claves.privateKey)).toString('base64');
  return {
    ca: ca.toString('pem'),
    certificado: servidor.toString('pem'),
    clave: `-----BEGIN PRIVATE KEY-----\n${clave}\n-----END PRIVATE KEY-----\n`,
  };
}
