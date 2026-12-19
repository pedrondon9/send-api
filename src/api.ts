import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';

const api = await NestFactory.create(ApiModule);
await api.listen(3000);
