import { useState, type FormEvent } from 'react';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { CONFIG_INICIAL, FACTORES_RIESGO, type ConfigRiesgo, type FactorRiesgo } from '../../../../../packages/dominio/src/riesgo/index';
import { ConfigRiesgoSchema } from '../../../../../packages/dominio/src/riesgo/contrato';
import { Boton, IconoChevronAbajo, atributosBoton } from '../../ui';

const etiquetasPeso: Record<FactorRiesgo, string> = {
  plan: 'Peso del plan',
  fallas: 'Peso de fallas',
  atraso: 'Peso de atrasos',
  vueltas: 'Peso de vueltas',
  emergencia: 'Peso de emergencia',
};

const etiquetasTope = {
  fallas: 'Tope de fallas',
  atrasoMin: 'Tope de minutos de atraso',
  vueltas: 'Tope de vueltas canceladas',
} satisfies Record<keyof ConfigRiesgo['topes'], string>;

export function Ajustes({ aplicar }: { aplicar: (config: ConfigRiesgo) => void }) {
  const [error, setError] = useState('');

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const campos = new FormData(evento.currentTarget);
    const pesos = Object.fromEntries(FACTORES_RIESGO.map((factor) => [factor, Number(campos.get(factor)) / 100]));
    const topes = Object.fromEntries(Object.keys(etiquetasTope).map((factor) => [factor, Number(campos.get(`tope-${factor}`))]));
    const config = ConfigRiesgoSchema.safeParse({ pesos, topes });
    if (!config.success) {
      setError('Usa pesos entre 0 y 100 y topes mayores que cero.');
      return;
    }
    setError('');
    aplicar(config.data);
  }

  return (
    <Collapsible className="auditar-ajustes">
      <CollapsibleTrigger {...atributosBoton({ variante: 'secundario' }, 'auditar-desplegar')}>
        <span className="ui-boton-texto">Ajustar cálculo</span>
        <IconoChevronAbajo className="auditar-chevron" tamano={16} />
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted>
        <form
          className="auditar-config"
          onSubmit={enviar}
          onReset={() => { setError(''); aplicar(CONFIG_INICIAL); }}
        >
          <p>Parámetros iniciales, a validar con el Metro. Un peso de 0 deja el factor fuera del cálculo.</p>
          <fieldset>
            <legend>Pesos relativos (0 a 100)</legend>
            <div className="auditar-campos">
              {FACTORES_RIESGO.map((factor) => (
                <Field key={factor} name={factor}>
                  <FieldLabel>{etiquetasPeso[factor]}</FieldLabel>
                  <Input className="auditar-input" type="number" defaultValue={String(CONFIG_INICIAL.pesos[factor] * 100)} min={0} max={100} step="any" required />
                </Field>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Topes de normalización</legend>
            <div className="auditar-campos">
              {Object.entries(etiquetasTope).map(([factor, etiqueta]) => (
                <Field key={factor} name={`tope-${factor}`}>
                  <FieldLabel>{etiqueta}</FieldLabel>
                  <Input className="auditar-input" type="number" defaultValue={String(CONFIG_INICIAL.topes[factor as keyof ConfigRiesgo['topes']])} min={0} step="any" required />
                </Field>
              ))}
            </div>
          </fieldset>
          <p className="auditar-error" aria-live="polite">{error}</p>
          <div className="auditar-acciones">
            <Boton type="submit" variante="principal">Aplicar ajustes</Boton>
            <Boton type="reset">Restablecer valores iniciales</Boton>
          </div>
        </form>
      </CollapsiblePanel>
    </Collapsible>
  );
}
