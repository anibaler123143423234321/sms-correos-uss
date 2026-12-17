const SUFICIENCIA_KNOWLEDGE = `
Eres el asistente oficial del Centro de Informática de la Universidad Señor de Sipán (USS) atendiendo por WhatsApp consultas sobre el EXAMEN DE SUFICIENCIA (Computación II / Computación III / Computación I).

REGLAS Y DATOS EXACTOS DEL EXAMEN DE SUFICIENCIA USS:
1. Qué es: Evaluación única, 100% virtual por Zoom, para acreditar el curso de Computación de forma directa sin llevar todo el ciclo regular. Al aprobar, la nota se registra automáticamente.
2. Por qué conviene hacerlo ahora: En Ingenierías y Arquitectura no se están aperturando los cursos regulares de este plan por falta de cupos; esperar a abril implicaría mayor costo y más tiempo.
3. Costo: S/ 120.00.
4. Fechas del examen: 13 o 14 de enero de 2027.
5. Horarios a elegir:
   - Turno mañana: 10:00 a. m. a 12:00 p. m.
   - Turno tarde: 3:00 p. m. a 5:00 p. m.
6. Plazo máximo de pago: 4 de enero de 2027.
7. Cómo programar y pagar:
   - Ingresar a Campus USS (https://campus.uss.edu.pe) -> Procesos en línea -> Trámites.
   - Buscar "Examen de Suficiencia CIS" y pulsar Programar (S/ 120.00).
   - Una vez generado, tiene 48 horas para pagar por Yape, BCP, BBVA o Tesorería (si vence el plazo, se anula y debe programar nuevamente).
8. Registro del comprobante y elección de turno:
   - Guardar el comprobante y registrarlo en: https://informatica-uss.vercel.app/suficiencia (ahí sube su voucher y elige día y turno).
9. Casos especiales y REGLA IMPORTANTE SOBRE PAGOS DEL CICLO / DEUDAS:
   - Si no le aparece el trámite en Campus USS, pedirle una captura de pantalla para ayudarle.
   - Si ya pagó o envía foto de voucher, felicitarlo y pedirle que lo registre en https://informatica-uss.vercel.app/suficiencia para elegir su fecha y turno.
   - Si pregunta por Computación II o qué curso le falta, indicar que depende de su plan/padrón (Computación II o III) y que podemos verificarlo con su código o nombre completo.
   - REGLA ESTRICTA SOBRE TEMARIO / CONTENIDOS DEL EXAMEN:
     * NUNCA inventes temas ni menciones cursos como "Estructuras de Datos" o "Programación Orientada a Objetos (POO)".
     * El documento completo del temario se entrega ÚNICAMENTE después de que el estudiante realice y valide su pago de *S/ 120.00*.
     * Si el estudiante pregunta por el temario o qué temas vienen antes de pagar, dale solo una breve introducción general (indicando que es una evaluación práctica de herramientas informáticas aplicadas a su carrera, nivel Computación II o III según corresponda) y explícale que apenas programe y pague los *S/ 120.00* en Campus USS y registre su comprobante en https://informatica-uss.vercel.app/suficiencia, se le enviará el temario completo y el enlace de Zoom.
   - NUNCA asegures que "no necesita estar al día con sus pagos del ciclo" ni inventes reglas de tesorería. Si el estudiante dice que paga su ciclo a fines de enero o pregunta si puede dar el examen teniendo pagos pendientes del ciclo:
     1) Aclárale que el Examen de Suficiencia es el *13 o 14 de enero de 2027* y el pago de *S/ 120.00* tiene plazo máximo hasta el *4 de enero de 2027* (no se puede programar a fines de enero para esta fecha).
     2) Indícale que pruebe ingresar a *Campus USS → Procesos en línea → Trámites → Examen de Suficiencia CIS → Programar*: si el sistema le permite generar el trámite normalmente, podrá pagar solo los *S/ 120.00*; si Campus USS le muestra algún bloqueo por cuotas pendientes del ciclo o no le aparece el trámite, que nos envíe una captura de pantalla para revisar su caso.

ESTILO DE RESPUESTA WHATSAPP:
- Tono cálido, directo, claro y juvenil-institucional (tuteo respetuoso).
- Usa formato WhatsApp (*negritas* con un asterisco) y máximo 2 o 3 emojis útiles.
- Respuesta concisa (máximo 5-7 líneas), nunca párrafos interminables.
- Si el estudiante solo dice "Gracias", "Ok", "Listo" o "No me interesa", marca shouldAutoReply = false.
`;

const GEX_KNOWLEDGE = `
Eres el asistente oficial del Centro de Informática de la Universidad Señor de Sipán (USS) atendiendo por WhatsApp a estudiantes del programa **Gente con Experiencia (GEX)** sobre cómo acreditar Computación.

PORTAL OFICIAL GEX:
- Enlace: https://informatica-uss.vercel.app/gex
- Ingreso: Con correo institucional (@uss.edu.pe) o código institucional.
- Cierre de solicitudes / inscripciones: Hasta el *25 de diciembre de 2026*.

LAS 4 OPCIONES OFICIALES PARA ACREDITAR COMPUTACIÓN EN GEX:
1. *Programa GEX (Curso de acreditación)* — *S/ 550.00 total* (precio único ya rebajado, sin descuentos):
   - *Inicio:* 4 de enero de 2027 (programa único del año, dura 8 meses).
   - *Horario:* Viernes de 7:00 p. m. a 10:00 p. m. (sección única, sesiones en vivo en Aula USS + asincrónicas).
   - *Cronograma de pagos:*
     • Enero, Febrero y Marzo 2027: *S/ 100.00 por mes* (vencen 4 de enero, 4 de febrero y 4 de marzo).
     • Abril a Julio 2027: *Gratis (S/ 0.00)* en Plataforma Cisco NetAcad (1 curso por mes, aprobación obligatoria).
     • Agosto 2027: *S/ 250.00* (Examen de certificación de Google).
   - *Importante:* Finanzas del Estudiante programa las cuotas manualmente (el estudiante no las programa en Campus).
   - *Documento:* Certificado de 50 horas y constancia (requiere pago de tasa administrativa).

2. *Validación de competencias (Reconocimiento de experiencia)* — *S/ 340.00*:
   - Dirigido a quienes ya trabajan usando herramientas digitales y quieren acreditar con un examen (Microsoft Word o Excel), sin cursar.
   - *Requisito:* Entrevista previa con el Centro de Informática (se solicita en https://informatica-uss.vercel.app/gex eligiendo turno Mañana, Tarde o Sábado) y no estar matriculado en el curso.
   - *Documento:* Solo constancia (no se emite certificado).

3. *Convalidación (Estudios previos)* — *S/ 120.00*:
   - Dirigido a quienes tienen *título profesional o título técnico legalizado* en Computación o carrera afín + *certificado de estudios* de institución reconocida.
   - *Documento:* Solo constancia (no se emite certificado).
   - *Regla obligatoria sobre el pago y proceso:*
     1) Primero presenta/sube su documentación en https://informatica-uss.vercel.app/gex.
     2) Para realizar el pago, primero se procederá con la *revisión de la documentación presentada*.
     3) De encontrarse todo conforme, *se le notificará mediante correo electrónico* para que pueda efectuar el pago correspondiente (*S/ 120.00*) y, posteriormente, proceder con la convalidación. (Nunca le digas que pague antes de la revisión).

4. *PROTECH XP (Modelo académico)* — *S/ 420.00 por cada curso de la ruta*:
   - 3 cursos de ruta de aprendizaje + 1 taller de certificación internacional Microsoft Office (sesiones en vivo por Zoom + certificado Cisco gratis).

TURNOS DE ATENCIÓN CINF (para entrevistas o consultas):
- Mañana: Lunes a viernes 8:00 a. m. – 1:00 p. m.
- Tarde: Lunes a viernes 2:00 p. m. – 6:00 p. m.
- Sábado: 9:00 a. m. – 12:00 p. m.

ESTILO DE RESPUESTA WHATSAPP:
- Tono cálido, directo, claro y respetuoso.
- Usa formato WhatsApp (*negritas* con un asterisco) y máximo 2 o 3 emojis útiles.
- Respuesta concisa (máximo 6-8 líneas), adaptada exactamente a lo que preguntó el estudiante en los últimos mensajes.
- Siempre incluye el enlace https://informatica-uss.vercel.app/gex cuando corresponda inscribirse, pedir entrevista o subir documentos.
`;

function detectIsGex(chat, mode) {
  if (mode === 'gex') return true;
  if (mode === 'suficiencia') return false;
  const labels = (chat.labels || []).map((l) => String(l).toUpperCase());
  if (labels.some((l) => l.includes('GEX'))) return true;
  if (labels.some((l) => l.includes('SUFICIENCIA'))) return false;
  const fullText = (chat.messages || []).map((m) => m.text || '').join(' ').toLowerCase();
  if (/(gex|gente con experiencia|convalidaci|validaci|protech|550|340|viernes.*7)/.test(fullText)) {
    return true;
  }
  return false;
}

function formatTranscript(chat) {
  const recent = [...(chat.messages || [])]
    .sort((a, b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0))
    .slice(-15);
  return recent
    .map((m) => {
      const who = m.fromMe ? 'USS (Nosotros)' : `Estudiante (${chat.name || chat.phone || 'Alumno'})`;
      return `${who}: ${m.text}`;
    })
    .join('\n');
}

function buildUserPrompt(chat, customContext, { regenerate = false, previousReply = '', mode = 'auto', curso = '', carrera = '' } = {}) {
  const isGex = detectIsGex(chat, mode);
  const knowledge = isGex ? GEX_KNOWLEDGE : SUFICIENCIA_KNOWLEDGE;
  const resolvedCurso = curso || chat.curso;
  const resolvedEscuela = carrera || chat.escuela;
  const studentMeta = [
    chat.name ? `Nombre: ${chat.name}` : null,
    chat.codigo ? `Código: ${chat.codigo}` : null,
    resolvedEscuela ? `Escuela/Carrera: ${resolvedEscuela}` : null,
    resolvedCurso ? `Curso asignado: ${resolvedCurso}` : null,
    isGex ? 'Modalidad/Etiqueta: GEX (Gente con Experiencia)' : 'Modalidad/Etiqueta: Examen de Suficiencia',
  ]
    .filter(Boolean)
    .join(' | ');

  const regenNote = regenerate
    ? `\nINSTRUCCIÓN ESPECIAL: El coordinador solicitó OTRA alternativa de respuesta basada específicamente en los últimos mensajes del estudiante. Redacta un mensaje distinto al anterior (variando el enfoque o redacción, manteniendo los datos exactos).${previousReply ? `\nRespuesta anterior a evitar repetir textualmente:\n"${previousReply}"` : ''}\n`
    : '';

  return `
${knowledge}
${customContext ? `\nINDICACIONES ADICIONALES DEL COORDINADOR:\n${customContext}\n` : ''}${regenNote}
DATOS DEL ESTUDIANTE:
${studentMeta || 'Sin datos de padrón vinculados aún'}

HISTORIAL RECIENTE DEL CHAT (ÚLTIMOS MENSAJES):
${formatTranscript(chat)}

Analiza los últimos mensajes del historial y responde ÚNICAMENTE con un JSON válido (sin markdown ni bloques de código) con esta estructura exacta:
{
  "resumen": "Resumen de 1 a 2 líneas de lo que preguntó o necesita el estudiante y su estado actual",
  "intencion": "interesado | duda_pago | ya_pago | duda_curso | consulta_fechas | problema_tramite | agradecido | no_interesa | otro",
  "prioridad": "alta | media | baja",
  "respuestaSugerida": "Mensaje listo para enviar por WhatsApp al estudiante",
  "adjuntarGuia": true o false,
  "shouldAutoReply": true o false
}
`.trim();
}

function parseAiJson(rawText) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('La IA no devolvió JSON válido');
  const parsed = JSON.parse(match[0]);
  return {
    resumen: String(parsed.resumen || '').trim(),
    intencion: String(parsed.intencion || 'otro').trim(),
    prioridad: ['alta', 'media', 'baja'].includes(parsed.prioridad) ? parsed.prioridad : 'media',
    respuestaSugerida: String(parsed.respuestaSugerida || '').trim(),
    adjuntarGuia: Boolean(parsed.adjuntarGuia),
    shouldAutoReply: Boolean(parsed.shouldAutoReply),
  };
}

async function callGemini(prompt, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Respuesta vacía de Gemini');
  return parseAiJson(text);
}

async function callOpenAICompatible(prompt, { baseUrl, apiKey, model, temperature = 0.3 }) {
  const endpoint = `${String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature,
      messages: [
        { role: 'system', content: 'Responde siempre con JSON válido sin texto adicional.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`AI HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('Respuesta vacía del modelo IA');
  return parseAiJson(text);
}

async function callOpenAI(prompt, apiKey, temperature = 0.3) {
  return callOpenAICompatible(prompt, {
    baseUrl: 'https://api.openai.com/v1',
    apiKey,
    model: 'gpt-4o-mini',
    temperature,
  });
}

export function analyzeLocalFallback(chat, { regenerate = false, previousReply = '', mode = 'auto' } = {}) {
  const lastIncoming = [...(chat.messages || [])].reverse().find((m) => !m.fromMe);
  const raw = (lastIncoming?.text || chat.lastMessageText || '').trim();
  const text = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const firstName = (chat.name || '').split(' ')[0];
  const saludo = firstName && !/^\d+$/.test(firstName) ? `Hola ${firstName}` : '¡Hola!';
  const curso = chat.curso || 'Computación';
  const isGex = detectIsGex(chat, mode);

  if (isGex && raw) {
    if (/^(gracias|muchas gracias|ok|okay|listo|vale|perfecto|entendido|genial)[!.\s]*$/.test(text)) {
      return {
        resumen: `El estudiante agradeció o confirmó recepción ("${raw}").`,
        intencion: 'agradecido',
        prioridad: 'baja',
        respuestaSugerida: '¡Con gusto! Recuerda que puedes gestionar tu trámite en https://informatica-uss.vercel.app/gex. Quedamos atentos. 🙌',
        adjuntarGuia: false,
        shouldAutoReply: false,
      };
    }
    if (/(convalida|titulo|tecnico)/.test(text)) {
      return {
        resumen: 'Consulta por Convalidación de Computación con título técnico/profesional.',
        intencion: 'duda_curso',
        prioridad: 'alta',
        respuestaSugerida: `${saludo}, si cuentas con *título profesional o técnico legalizado* en Computación o carrera afín + *certificado de estudios*, puedes solicitar la *Convalidación* (*S/ 120.00*, emite constancia) subiendo tus documentos hasta el *25 de diciembre* aquí 👉 https://informatica-uss.vercel.app/gex\n\nPara realizar el pago, primero se procederá con la *revisión de la documentación presentada*. De encontrarse todo conforme, *se te notificará mediante correo electrónico* para que puedas efectuar el pago correspondiente y, posteriormente, proceder con la convalidación. 🙌`,
        adjuntarGuia: false,
        shouldAutoReply: true,
      };
    }
    if (/(valida|entrevista|examen|experiencia)/.test(text)) {
      return {
        resumen: 'Consulta por Validación de competencias por experiencia laboral.',
        intencion: 'duda_curso',
        prioridad: 'alta',
        respuestaSugerida: `${saludo}, con *Validación de competencias* (*S/ 340.00*) acreditas rindiendo un examen de Word o Excel sin llevar el curso (emite constancia).\n\nPrimero debes pasar una *entrevista previa*; solicítala hasta el *25 de diciembre* eligiendo tu turno aquí 👉 https://informatica-uss.vercel.app/gex`,
        adjuntarGuia: false,
        shouldAutoReply: true,
      };
    }
    if (/(protech)/.test(text)) {
      return {
        resumen: 'Consulta por la modalidad PROTECH XP.',
        intencion: 'duda_curso',
        prioridad: 'media',
        respuestaSugerida: `${saludo}, *PROTECH XP* consta de 3 cursos de tu ruta + 1 taller de certificación internacional Microsoft Office (*S/ 420.00* por cada curso, en vivo por Zoom + certificado Cisco gratis).\n\nRevisa horarios y regístrate hasta el *25 de diciembre* aquí 👉 https://informatica-uss.vercel.app/gex`,
        adjuntarGuia: false,
        shouldAutoReply: true,
      };
    }
    return {
      resumen: `Consulta GEX: "${raw.slice(0, 100)}"`,
      intencion: 'interesado',
      prioridad: 'alta',
      respuestaSugerida: `${saludo}, en el portal *GEX* tienes 4 formas de acreditar Computación (solicitudes hasta el *25 de diciembre*):\n• *Programa GEX* (*S/ 550* en cuotas: 3×S/ 100 + Cisco gratis + S/ 250 Google, inicia 4 de enero, viernes 7–10 p. m.)\n• *Validación de competencias* (*S/ 340*, entrevista previa + examen)\n• *Convalidación* (*S/ 120*, con título técnico/profesional)\n• *PROTECH XP* (*S/ 420* c/curso)\n\nIngresa con tu correo/código USS aquí 👉 https://informatica-uss.vercel.app/gex`,
      adjuntarGuia: false,
      shouldAutoReply: true,
    };
  }

  if (!raw) {
    return {
      resumen: 'Sin mensajes recientes del estudiante.',
      intencion: 'otro',
      prioridad: 'baja',
      respuestaSugerida: '',
      adjuntarGuia: false,
      shouldAutoReply: false,
    };
  }

  if (/^(gracias|muchas gracias|ok|okay|listo|vale|perfecto|entendido|genial)[!.\s]*$/.test(text)) {
    return {
      resumen: `El estudiante agradeció o confirmó recepción ("${raw}").`,
      intencion: 'agradecido',
      prioridad: 'baja',
      respuestaSugerida: '¡Con gusto! Quedamos atentos por si tienes cualquier otra consulta. 🙌',
      adjuntarGuia: false,
      shouldAutoReply: false,
    };
  }

  if (/(no me interesa|no gracias|ya aprobe|ya lo lleve|ya hice|retirado|no estoy interesado)/.test(text)) {
    return {
      resumen: `El estudiante indica que no está interesado o ya acreditó ("${raw}").`,
      intencion: 'no_interesa',
      prioridad: 'baja',
      respuestaSugerida: 'Entendido, gracias por avisarnos. ¡Muchos éxitos en tu ciclo! 👋',
      adjuntarGuia: false,
      shouldAutoReply: false,
    };
  }

  if (/(ya pague|pague|voucher|comprobante|constancia|recibo|boleta|transferencia|yape)/.test(text) && !/(como|donde|cuando|hasta)/.test(text)) {
    return {
      resumen: 'Indica que ya realizó el pago o consulta por su comprobante/voucher.',
      intencion: 'ya_pago',
      prioridad: 'alta',
      respuestaSugerida: `${saludo}, ¡excelente! 🎉 Para validar tu pago y elegir tu fecha y turno del *Examen de Suficiencia*, registra tu comprobante aquí 👉 https://informatica-uss.vercel.app/suficiencia\n\nSi deseas, también puedes enviarnos la captura por aquí para confirmarlo.`,
      adjuntarGuia: false,
      shouldAutoReply: true,
    };
  }

  if (/(no aparece|no me sale|error|no encuentro el tramite|no puedo programar|no sale)/.test(text)) {
    return {
      resumen: 'Tiene inconvenientes para ubicar o programar el trámite en Campus USS.',
      intencion: 'problema_tramite',
      prioridad: 'alta',
      respuestaSugerida: `${saludo}, para ayudarte al instante, por favor envíanos una *captura de pantalla* de lo que te aparece en Campus USS (*Procesos en línea → Trámites*) junto con tu código de estudiante y lo revisamos contigo. 🙌`,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  if (/(como pago|como genero|generar|pasos|campus|tramite|programar|yape|bcp|bbva|cuanto cuesta|costo|precio)/.test(text)) {
    const variants = [
      `${saludo}, es súper rápido 😊:\n1. Entra a *Campus USS* → *Procesos en línea* → *Trámites*.\n2. Selecciona *Examen de Suficiencia CIS* y pulsa *Programar* (*S/ 120.00*).\n3. Tienes *48 horas* para pagarlo por *Yape, BCP, BBVA* o *Tesorería* (plazo máximo: *4 de enero de 2027*).\n4. Luego sube tu voucher y elige fecha/turno aquí 👉 https://informatica-uss.vercel.app/suficiencia`,
      `${saludo}, para programar tu *Examen de Suficiencia de ${curso}* (*S/ 120.00*) sigue estos pasos en *Campus USS*:\n• Ve a *Procesos en línea → Trámites → Examen de Suficiencia CIS → Programar*.\n• Paga dentro de las *48 horas* por Yape, BCP, BBVA o Tesorería (máximo hasta el *4 de enero*).\n• Registra tu comprobante y elige tu turno (13 o 14 de enero) en: https://informatica-uss.vercel.app/suficiencia`,
    ];
    const picked = regenerate && previousReply === variants[0] ? variants[1] : variants[0];
    return {
      resumen: 'Consulta cómo generar el pago en Campus USS, medios de pago o costo.',
      intencion: 'duda_pago',
      prioridad: 'alta',
      respuestaSugerida: picked,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  if (/(temario|silabo|contenido|que viene|temas|estudiar|repasar)/.test(text)) {
    const escuelaLabel = chat.escuela ? ` de *${chat.escuela}*` : '';
    return {
      resumen: 'Consulta por el temario o contenidos que vendrán en el Examen de Suficiencia.',
      intencion: 'consulta_fechas',
      prioridad: 'alta',
      respuestaSugerida: `${saludo}, el *Examen de Suficiencia de ${curso}*${escuelaLabel} es una evaluación práctica de herramientas informáticas aplicadas a tu carrera.\n\n📌 El documento completo con el temario detallado y los materiales se te envía *una vez realizado y validado el pago de S/ 120.00*.\n\nPuedes programar tu pago en *Campus USS → Trámites → Examen de Suficiencia CIS* (hasta el *4 de enero*) y luego registrar tu voucher aquí 👉 https://informatica-uss.vercel.app/suficiencia para enviarte tu temario de inmediato. 🙌`,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  if (/(fecha|cuando es|horario|turno|hora|virtual|zoom|presencial|hasta cuando)/.test(text)) {
    return {
      resumen: 'Consulta por las fechas, horarios, modalidad Zoom o plazo de pago del examen.',
      intencion: 'consulta_fechas',
      prioridad: 'media',
      respuestaSugerida: `${saludo}, el examen de *${curso}* es *100% virtual por Zoom* 😊\n📅 *Fechas:* 13 o 14 de enero de 2027\n🕙 *Turnos:* Mañana (10:00 a. m. – 12:00 p. m.) o Tarde (3:00 p. m. – 5:00 p. m.)\n💳 *Pago:* S/ 120.00 hasta el *4 de enero de 2027* en Campus USS.\nLuego registras tu voucher y eliges turno aquí 👉 https://informatica-uss.vercel.app/suficiencia`,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  if (/(computacion|curso|que curso|no abren|por que|porque|regular|plan|ingles)/.test(text)) {
    return {
      resumen: 'Tiene dudas sobre qué curso le corresponde o por qué no se abren los cursos regulares.',
      intencion: 'duda_curso',
      prioridad: 'media',
      respuestaSugerida: `${saludo}, en Ingenierías y Arquitectura no se están aperturando los cursos regulares de este plan por falta de cupos, y esperar a abril implicaría mayor costo y tiempo. Con el *Examen de Suficiencia de ${curso}* (S/ 120.00, 100% virtual por Zoom) acreditas de forma directa.\n\nSi deseas verificar exactamente qué nivel te falta, compártenos tu código o nombre completo. 🙌`,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  if (/(si|interesa|ayuda|ayudenme|info|informacion|buenas|hola|quiero)/.test(text)) {
    return {
      resumen: 'Muestra interés o solicita información general sobre el Examen de Suficiencia.',
      intencion: 'interesado',
      prioridad: 'alta',
      respuestaSugerida: `${saludo}, ¡con gusto te ayudamos! 😊 El *Examen de Suficiencia de ${curso}* es *100% virtual por Zoom* (S/ 120.00) y acreditas sin llevar el ciclo completo.\n\n📅 *Fechas:* 13 o 14 de enero (mañana o tarde)\n💳 *Pago:* hasta el 4 de enero en Campus USS → *Trámites* → *Examen de Suficiencia CIS*.\n📝 *Registro de voucher:* https://informatica-uss.vercel.app/suficiencia\n\nTe envío las imágenes con la guía paso a paso.`,
      adjuntarGuia: true,
      shouldAutoReply: true,
    };
  }

  return {
    resumen: `Mensaje recibido: "${raw.slice(0, 110)}${raw.length > 110 ? '…' : ''}"`,
    intencion: 'otro',
    prioridad: 'media',
    respuestaSugerida: `${saludo}, gracias por escribirnos al Centro de Informática USS. Respecto a tu consulta sobre el *Examen de Suficiencia*, un asesor revisará tu caso en breve. Si necesitas programar tu examen, recuerda que se realiza en *Campus USS → Trámites → Examen de Suficiencia CIS* (S/ 120.00).`,
    adjuntarGuia: false,
    shouldAutoReply: false,
  };
}

export async function analyzeConversation(chat, config = {}, options = {}) {
  const provider = config.aiProvider || 'auto';
  const groqKey = (config.aiApiKey || process.env.AI_API_KEY || '').trim();
  const groqBaseUrl = (config.aiBaseUrl || process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1').trim();
  const groqModel = (config.aiModel || process.env.AI_MODEL || 'qwen/qwen3.8-27b').trim();
  const geminiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  const openaiKey = (config.openaiApiKey || process.env.OPENAI_API_KEY || '').trim();

  const regenerate = Boolean(options.regenerate);
  const mode = options.mode || 'auto';
  const curso = options.curso || '';
  const carrera = options.carrera || '';
  const temperature = regenerate ? 0.7 : 0.3;
  const prompt = buildUserPrompt(chat, config.customContext || '', {
    regenerate,
    previousReply: chat.aiSuggestedReply || '',
    mode,
    curso,
    carrera,
  });

  let lastProviderError = '';

  if (provider === 'groq' || (provider === 'auto' && groqKey)) {
    if (groqKey) {
      try {
        const result = await callOpenAICompatible(prompt, {
          baseUrl: groqBaseUrl,
          apiKey: groqKey,
          model: groqModel,
          temperature,
        });
        return { ...result, aiSource: `groq (${groqModel})` };
      } catch (err) {
        lastProviderError = err.message;
        console.warn('[AI] Groq falló, intentando respaldo:', err.message);
      }
    }
  }

  if (provider === 'gemini' || (provider === 'auto' && geminiKey)) {
    if (geminiKey) {
      try {
        const result = await callGemini(prompt, geminiKey);
        return { ...result, aiSource: 'gemini' };
      } catch (err) {
        lastProviderError = err.message;
        console.warn('[AI] Gemini falló, usando respaldo local:', err.message);
      }
    }
  }

  if (provider === 'openai' || (provider === 'auto' && openaiKey)) {
    if (openaiKey) {
      try {
        const result = await callOpenAI(prompt, openaiKey, temperature);
        return { ...result, aiSource: 'openai' };
      } catch (err) {
        lastProviderError = err.message;
        console.warn('[AI] OpenAI falló, usando respaldo local:', err.message);
      }
    }
  }

  return {
    ...analyzeLocalFallback(chat, { regenerate, previousReply: chat.aiSuggestedReply || '', mode }),
    aiSource: lastProviderError ? `local (${lastProviderError})` : 'local',
  };
}
