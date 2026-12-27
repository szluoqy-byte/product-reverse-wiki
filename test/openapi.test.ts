import type * as Wiki from '../shared/knowledge.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeOpenAPI, matchOperation } from '../src/openapi.ts';

const input = 'src/main/resources/clinic.yml';
const spec = `openapi: 3.0.1
servers:
  - url: /default
paths:
  /owners/{ownerId}/notes:
    servers: [{url: /records}]
    parameters:
      - {name: ownerId, in: path, required: true}
    post:
      operationId: addNoteToOwner
      servers: [{url: /writer}]
      tags: [notes]
      parameters:
        - {name: ownerId, in: path, required: true}
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Note'
      responses:
        '201': {description: Created}
    get:
      operationId: listNotes
      responses:
        200: {description: OK}
  /notes:
    post:
      operationId: addNote
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Fields'
      responses:
        201: {description: Created}
components:
  schemas:
    Fields:
      type: object
      properties:
        date:
          type: string
          format: date
        note: {type: string, minLength: 1, maxLength: 40}
        serverId: {type: string, readOnly: true}
      required:
        - date
        - serverId
    Note:
      allOf:
        - $ref: '#/components/schemas/Fields'
        - type: object
          required: [note]
`;

const analyze = (source:string) => analyzeOpenAPI(new Map([[input, source]]));
const quote = (ref:Pick<Wiki.SourceRef,"start"|"end">) => spec.split('\n').slice(ref.start - 1, ref.end).join('\n').trim();

test('preserve YAML declaration and required locations when allOf introduces a separate required list', async () => {
  const { operations, gaps } = await analyze(spec);
  assert.deepEqual(gaps, []);
  assert.equal(operations.length, 3);
  const [create, list, alternate] = operations;
  assert.equal(create.verb, 'POST');
  assert.equal(create.id, 'addNoteToOwner');
  assert.equal(quote(create.pathRef!), '/owners/{ownerId}/notes:');
  assert.equal(create.ref.path, input);
  assert.equal(create.ref.start, 9);
  assert.equal(create.ref.end, 21);
  assert.equal(create.parameters.length, 1);
  assert.equal(create.parameters[0].ref.start, 14);
  assert.equal(list.parameters[0].ref.start, 8);
  assert.equal(create.responses[0].status, '201');
  assert.equal(list.responses[0].status, '200');
  assert.deepEqual(operations.map(o => o.servers[0].url), ['/writer', '/records', '/default']);
  assert.equal(quote(alternate.servers[0].ref), '- url: /default');
  assert.deepEqual(create.fields.map(f => f.name), ['date', 'note']);
  const [date, note] = create.fields;
  assert.equal(date.schema, 'Fields');
  assert.equal(date.format, 'date');
  assert.equal(date.required, true);
  assert.equal(quote(date.requiredRef), '- date');
  assert.match(quote(date.ref), /^date:\n.*type: string\n.*format: date$/);
  assert.deepEqual(alternate.fields[0].ref, date.ref);
  assert.equal(note.minLength, 1);
  assert.equal(note.maxLength, 40);
  assert.equal(note.required, true);
  assert.equal(quote(note.requiredRef), 'required: [note]');
  assert.equal(alternate.fields[1].required, false);
  assert.equal(alternate.fields[1].requiredRef, undefined);
});

test('removing required on the shared declaration updates both consumers', async () => {
  const { operations, gaps } = await analyze(spec.replace('        - date\n', ''));
  assert.deepEqual(gaps, []);
  const dates = operations.flatMap(op => op.fields.filter(f => f.name === 'date'));
  assert.equal(dates.length, 2);
  assert.ok(dates.every(f => f.required === false && !f.requiredRef));
});

test('only a unique verb and URL template match, independent of operationId', async () => {
  const { operations } = await analyze(spec);
  const path = '/owners/{id}/notes';
  assert.equal(matchOperation(operations, 'post', path)?.id, 'addNoteToOwner');
  assert.equal(matchOperation(operations, 'GET', path)?.id, 'listNotes');
  assert.equal(matchOperation(operations, 'PUT', path), null);
  assert.equal(matchOperation(operations, 'POST', null as unknown as string), null);
  assert.equal(matchOperation(operations, 'POST', '/v2' + path), null);
  const duplicate = { ...operations[0], id: 'otherProvider', path };
  assert.equal(matchOperation([...operations, duplicate], 'POST', path), null);
});

test('external references are left unresolved, never silently treated as optional fields', async () => {
  const external = spec.replace('#/components/schemas/Fields', 'file:///nonexistent.yml#/Fields');
  const { operations, gaps } = await analyze(external);
  assert.ok(gaps.some(gap => gap.includes('非本地引用')));
  assert.deepEqual(operations[2].fields, []);
  const variants = await analyze(spec.replace('allOf:', 'oneOf:'));
  assert.ok(variants.gaps.length);
  assert.deepEqual(variants.operations[0].fields, []);
});

test('cyclic or malformed allOf branches do not downgrade required fields to optional', async () => {
  for (const changed of [
    spec.replace('        - type: object', "        - $ref: '#/components/schemas/Note'"),
    spec.replace('required: [note]', 'required: note')
  ]) {
    const { operations, gaps } = await analyze(changed);
    assert.ok(gaps.length);
    assert.deepEqual(operations[0].fields, []);
    assert.equal(operations[2].fields[0].required, true);
  }
});

test('broken references are confined to their contract, without guessed data or source excerpts', async () => {
  const { operations, gaps } = await analyzeOpenAPI(new Map([
    ['broken.yaml', spec.replace('/schemas/Fields', '/schemas/missing')],
    ['unrelated.yaml', 'production: true'],
    ['contract.json', JSON.stringify({
      openapi: '3.0.3', paths: { '/ready': { get: { operationId: 'ready', responses: {} } } }
    })]
  ]));
  assert.equal(operations.length, 1);
  assert.equal(operations[0].id, 'ready');
  assert.equal(operations[0].ref.start, 1);
  assert.deepEqual(operations[0].servers, []);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /broken.yaml/);
  assert.doesNotMatch(gaps[0], /missing/);
});
