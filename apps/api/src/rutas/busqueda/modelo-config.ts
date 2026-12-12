import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const modeloId = 'Xenova/multilingual-e5-small';
export const revisionModelo = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
export const archivosModelo = [
  { nombre: 'config.json', git: '4104f38273cc595fd9500fd243124e9f6cf383dc', bytes: 658 },
  { nombre: 'tokenizer_config.json', git: '059214673d9d6d2ee319411e2ffec8c024b816d5', bytes: 443 },
  { nombre: 'tokenizer.json', sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39', bytes: 17082730 },
  { nombre: 'onnx/model_quantized.onnx', sha256: 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193', bytes: 118308185 },
] as const;

export const raizModelos = () => resolve(process.env.MODELO_DIR || join(homedir(), '.ventana-segura', 'modelos'));
