# ADR 0004 · Adopción de ui-sdk para los controles interactivos

Estado · Aceptada  
Fecha y responsable · 2026-12-09 21:15 GYE · titular T-3  
Ticket · TMP-11 (ESQUELETO)

## Contexto y decisión

La app se usa de noche, en túnel, con guantes y a veces sin conexión; la accesibilidad (teclado, foco, ARIA, objetivos grandes) entra en la evaluación de «claridad y facilidad de uso». `ui-sdk` da comportamientos accesibles sin estilos propios, en React.

Decisión: `@ui-sdk/core` + `@ui-sdk/react`, importando cada componente desde su entrada (`@ui-sdk/react/<componente>`), con estilos propios a partir de tokens (DESIGN.md). **Versión exacta fijada en `package.json` sin rangos (`"x.y.z"`)**; la fija ESQUELETO y la titular la anota aquí al integrar. Se empaqueta con Vite: ningún recurso desde CDN en la app (debe funcionar sin red).

## Consecuencias y evidencia

- Alternativa: shadcn/Radix. No por defecto: el kit adopta `ui-sdk` (SKILLS §2) y evita dos librerías de comportamiento.
- Comprobación: la propiedad de GO 3 del esqueleto renderiza un control de `ui-sdk` con prueba de teclado.
- Reconsiderar si falta un componente crítico y construirlo con `@ui-sdk/core` cuesta más de 1 h.

Versión fijada: `@ui-sdk/core` y `@ui-sdk/react` **0.1.0-beta.24** (Apache-2.0), integrada con TMP-11 el 9-dic.
