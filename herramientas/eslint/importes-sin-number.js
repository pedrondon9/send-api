import { ESLintUtils } from '@typescript-eslint/utils';
import ts from 'typescript';

// La regla reconoce un importe por su nombre. Un importe con otro nombre se le escapa:
// la protección completa es el tipo Xaf de src/dominio.
const PALABRAS_DE_DINERO = new Set([
  'importe',
  'importes',
  'saldo',
  'saldos',
  'comision',
  'comisiones',
  'iva',
  'ganancia',
  'ganancias',
  'capital',
  'efectivo',
  'deuda',
  'xaf',
]);

// Nombres que hablan de dinero pero no son una cantidad de XAF: porcentajes, plazos, contadores
const PALABRAS_QUE_EXIMEN = new Set([
  'puntos',
  'basicos',
  // Sufijo de los porcentajes del contrato: ivaPb, enviaPb...
  'pb',
  'porcentaje',
  'cantidad',
  'numero',
  'version',
  'dias',
  'horas',
  'minutos',
  'segundos',
  'ms',
  'id',
  'indice',
  'longitud',
]);

const CONVERSIONES = new Set(['Number', 'parseInt', 'parseFloat']);

export function esNombreDeImporte(nombre) {
  const palabras = nombre
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  return (
    palabras.some((p) => PALABRAS_DE_DINERO.has(p)) &&
    !palabras.some((p) => PALABRAS_QUE_EXIMEN.has(p))
  );
}

function nombreDe(nodo) {
  if (nodo?.type === 'Identifier' || nodo?.type === 'PrivateIdentifier') return nodo.name;
  if (nodo?.type === 'Literal' && typeof nodo.value === 'string') return nodo.value;
  if (nodo?.type === 'MemberExpression') return nombreDe(nodo.property);
  return undefined;
}

export default ESLintUtils.RuleCreator.withoutDocs({
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      number: '«{{nombre}}» es un importe: usa bigint, o texto decimal en JSON. Nunca number.',
      conversion: 'No conviertas el importe «{{nombre}}» a number.',
    },
  },
  defaultOptions: [],
  create(contexto) {
    const servicios = ESLintUtils.getParserServices(contexto);
    const comprobador = servicios.program.getTypeChecker();

    function contieneNumber(tipo, profundidad = 0) {
      if (tipo.flags & ts.TypeFlags.NumberLike) return true;
      if (profundidad > 4) return false;
      if (tipo.isUnionOrIntersection()) {
        return tipo.types.some((t) => contieneNumber(t, profundidad + 1));
      }
      // Esquemas de Zod: z.number(), z.int(), z.coerce.number().optional()...
      const salida = tipo.getProperty('_output');
      if (salida) return contieneNumber(comprobador.getTypeOfSymbol(salida), profundidad + 1);
      // Listas y promesas de importes, y funciones que los devuelven
      if (comprobador.isArrayType(tipo) || tipo.getSymbol()?.name === 'Promise') {
        return comprobador.getTypeArguments(tipo).some((t) => contieneNumber(t, profundidad + 1));
      }
      return tipo
        .getCallSignatures()
        .some((f) => contieneNumber(f.getReturnType(), profundidad + 1));
    }

    function revisar(clave) {
      const nombre = nombreDe(clave);
      if (nombre === undefined || !esNombreDeImporte(nombre)) return;
      if (contieneNumber(servicios.getTypeAtLocation(clave))) {
        contexto.report({ node: clave, messageId: 'number', data: { nombre } });
      }
    }

    function revisarPatron(patron) {
      if (!patron) return;
      switch (patron.type) {
        case 'Identifier':
          return revisar(patron);
        case 'AssignmentPattern':
          return revisarPatron(patron.left);
        case 'RestElement':
          return revisarPatron(patron.argument);
        case 'TSParameterProperty':
          return revisarPatron(patron.parameter);
        case 'ArrayPattern':
          return patron.elements.forEach(revisarPatron);
        case 'ObjectPattern':
          return patron.properties.forEach((p) =>
            revisarPatron(p.type === 'RestElement' ? p.argument : p.value),
          );
      }
    }

    function revisarFuncion(nodo) {
      nodo.params.forEach(revisarPatron);
    }

    return {
      VariableDeclarator: (nodo) => revisarPatron(nodo.id),
      FunctionDeclaration(nodo) {
        revisar(nodo.id);
        revisarFuncion(nodo);
      },
      FunctionExpression: revisarFuncion,
      ArrowFunctionExpression: revisarFuncion,
      PropertyDefinition: (nodo) => revisar(nodo.key),
      MethodDefinition: (nodo) => revisar(nodo.key),
      TSPropertySignature: (nodo) => revisar(nodo.key),
      TSMethodSignature: (nodo) => revisar(nodo.key),
      'ObjectExpression > Property': (nodo) => revisar(nodo.key),
      CallExpression(nodo) {
        const funcion = nombreDe(nodo.callee);
        const nombre = nombreDe(nodo.arguments[0]);
        if (CONVERSIONES.has(funcion) && nombre !== undefined && esNombreDeImporte(nombre)) {
          contexto.report({ node: nodo, messageId: 'conversion', data: { nombre } });
        }
      },
      'UnaryExpression[operator="+"]'(nodo) {
        const nombre = nombreDe(nodo.argument);
        if (nombre !== undefined && esNombreDeImporte(nombre)) {
          contexto.report({ node: nodo, messageId: 'conversion', data: { nombre } });
        }
      },
    };
  },
});
