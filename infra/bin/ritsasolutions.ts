#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { RitsaSolutionsStack } from '../lib/ritsasolutions-stack';

// Todo este proyecto se despliega SOLO con el perfil AWS "aula"
// (cuenta 861418247819, us-east-1). La cuenta va fija a propósito: si
// alguien corre cdk con otro perfil/cuenta, CDK falla en vez de desplegar
// en el lugar equivocado. El perfil se fija en cdk.json ("profile": "aula").
const AULA_ACCOUNT = '861418247819';
const AULA_REGION = 'us-east-1';

const app = new cdk.App();

new RitsaSolutionsStack(app, 'RitsaSolutionsStack', {
  env: { account: AULA_ACCOUNT, region: AULA_REGION },
});
