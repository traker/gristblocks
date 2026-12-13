import { BoolControl } from "comps/controls/boolControl";
import { check } from "util/convertUtils";
import {
  BoolCodeControl,
  CustomRuleControl,
  NumberControl,
  RegexControl,
  StringControl,
} from "comps/controls/codeControl";
import { stringExposingStateControl } from "comps/controls/codeStateControl";
import { LabelControl } from "comps/controls/labelControl";
import { InputLikeStyleType, LabelStyleType, heightCalculator, widthCalculator } from "comps/controls/styleControlConstants";
import { Section, sectionNames, ValueFromOption } from "lowcoder-design";
import { debounce, fromPairs } from "lodash";
import React from "react";
import { css } from "styled-components";
import { EMAIL_PATTERN, URL_PATTERN } from "util/stringUtils";
import { MultiBaseComp, RecordConstructorToComp, RecordConstructorToView } from "lowcoder-core";
import { dropdownControl } from "../../controls/dropdownControl";
import { InputEventHandlerControl } from "../../controls/eventHandlerControl";
import { CompNameContext } from "comps/editorState";
import {
  ChildrenTypeToDepsKeys,
  CommonNameConfig,
  depsConfig,
} from "../../generators/withExposing";
import { formDataChildren } from "../formComp/formDataConstants";
import {
  disabledPropertyView,
  maxLengthPropertyView,
  minLengthPropertyView,
  placeholderPropertyView,
  regexPropertyView,
  requiredPropertyView,
  showDataLoadingIndicatorsPropertyView,
} from "comps/utils/propertyUtils";
import { trans } from "i18n";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { refMethods } from "comps/generators/withMethodExposing";
import { InputRef } from "antd/es/input";
import {
  blurMethod,
  clickMethod,
  focusWithOptions,
  selectMethod,
  setRangeTextMethod,
  setSelectionRangeMethod,
} from "comps/utils/methodUtils";
import { RefControl } from "comps/controls/refControl";
import { EvalParamType } from "comps/controls/actionSelector/executeCompTypes";

export const TextInputValidationOptions = [
  {
    label: "Text",
    value: "Text",
    extra: /.*/,
    help: "",
  },
  {
    label: "Email",
    value: "Email",
    extra: EMAIL_PATTERN,
    help: trans("validationDesc.email"),
  },
  {
    label: "URL",
    value: "URL",
    extra: URL_PATTERN,
    help: trans("validationDesc.url"),
  },
  {
    label: "Regex",
    value: "Regex",
    extra: undefined,
    help: trans("validationDesc.regex"),
  },
] as const;

type ValidationParams = {
  value: { value: string };
  required: boolean;
  minLength: number;
  maxLength: number;
  validationType: ValueFromOption<typeof TextInputValidationOptions>;
  regex: RegExp;
  customRule: string;
};

const valueInfoMap = fromPairs(
  TextInputValidationOptions.map((option) => [option.value, option])
);

export const textInputValidate = (
  props: ValidationParams
): {
  validateStatus: "success" | "warning" | "error" | "";
  help?: string;
} => {
  if (props.customRule) {
    return { validateStatus: "error", help: props.customRule };
  }
  const value = props.value.value;
  if (props.required && value.length === 0) {
    return { validateStatus: "error", help: trans("prop.required") };
  }
  if (props.maxLength > 0 && value.length > props.maxLength) {
    return {
      validateStatus: "error",
      help: trans("validationDesc.maxLength", { length: value.length, maxLength: props.maxLength }),
    };
  }
  if (props.minLength > 0 && value.length < props.minLength) {
    return {
      validateStatus: "error",
      help: trans("validationDesc.minLength", { length: value.length, minLength: props.minLength }),
    };
  }
  const optionValue = props.validationType;
  const regex: RegExp = valueInfoMap[optionValue]?.extra ?? props.regex; // pass if empty by default
  if (value && !regex.test(value)) {
    return { validateStatus: "error", help: valueInfoMap[optionValue].help };
  }
  return { validateStatus: "" };
};

const TextInputInvalidConfig = depsConfig<TextInputComp, ChildrenTypeToDepsKeys<TextInputComp>>({
  name: "invalid",
  desc: trans("export.invalidDesc"),
  depKeys: ["value", "required", "minLength", "maxLength", "validationType", "regex", "customRule"],
  func: (input) =>
    textInputValidate({
      ...input,
      value: { value: input.value },
    }).validateStatus !== "",
});

export const TextInputConfigs = [TextInputInvalidConfig, ...CommonNameConfig];

export const textInputChildren = {
  defaultValue: stringExposingStateControl("defaultValue"),
  value: stringExposingStateControl("value"),
  disabled: BoolCodeControl,
  label: LabelControl,
  placeholder: StringControl,
  onEvent: InputEventHandlerControl,
  readOnly: BoolControl,

  // validation
  required: BoolControl,
  showValidationWhenEmpty: BoolControl,
  minLength: NumberControl,
  maxLength: NumberControl,
  validationType: dropdownControl(TextInputValidationOptions, "Text"),
  regex: RegexControl,
  customRule: CustomRuleControl,

  ...formDataChildren,
};

export const textInputProps = (props: RecordConstructorToView<typeof textInputChildren>) => ({
  disabled: props.disabled,
  readOnly: props.readOnly,
  placeholder: props.placeholder,
  defaultValue: props.defaultValue.value,
  value: props.value.value,
  onFocus: () => props.onEvent("focus"),
  onBlur: () => props.onEvent("blur"),
  onPressEnter: () => props.onEvent("submit"),
});

/**
 * 🔌 GristBlocks — P5.6.8 / D3.1 : canal d'événements d'ÉDITION d'un Input.
 *
 * ## Pourquoi ce contexte
 *
 * L'état d'édition existe DÉJÀ dans `useTextInputProps` (`touchRef`), mais il est
 * consommé uniquement en interne. GristBlocks a besoin de savoir quand un
 * utilisateur commence et termine une saisie, pour ne pas écraser sa saisie ni
 * perdre une valeur de données arrivée entre-temps.
 *
 * ## Neutralité
 *
 * Le contexte vaut `undefined` par défaut. Hors du Studio GristBlocks, personne
 * ne le fournit : les deux appels sont des **no-ops**, et le comportement de
 * Lowcoder est **strictement inchangé**.
 *
 * `undefined` → pas d'abonné. Aucune allocation, aucune branche supplémentaire
 * dans le chemin normal.
 */
export const TextInputEditingContext = React.createContext<
  ((compName: string, editing: boolean) => void) | undefined
>(undefined);

export const useTextInputProps = (props: RecordConstructorToView<typeof textInputChildren>) => {
  const [validateState, setValidateState] = useState({});
  const changeRef = useRef(false)
  const touchRef = useRef(false);
  const [localInputValue, setLocalInputValue] = useState<string>('');

  const propsRef = useRef<RecordConstructorToView<typeof textInputChildren>>(props);
  propsRef.current = props;

  // 🔌 GristBlocks : canal optionnel d'édition. `undefined` hors Studio.
  const onEditingChange = React.useContext(TextInputEditingContext);
  const onEditingChangeRef = useRef(onEditingChange);
  onEditingChangeRef.current = onEditingChange;
  // Nom du comp, fourni par `CompNameContext` (gridItemComp.tsx:73) — c'est
  // EXACTEMENT la clé attendue par `editorState.getUICompByName`.
  const compName = React.useContext(CompNameContext);
  const compNameRef = useRef(compName);
  compNameRef.current = compName;

  /**
   * 🔌 Promesse du DERNIER `change()` déclenché.
   *
   * ⚠️ POURQUOI elle est nécessaire : `flush()` appelle `onChange`, qui passe par
   * `getPromiseAfterDispatch` (`promiseUtils.ts:29-63`) — donc par un `dispatch`
   * ASYNCHRONE. Un callback placé juste après `flush()` s'exécuterait AVANT que
   * la valeur soit intégrée, et la saisie écraserait ensuite la valeur appliquée.
   *
   * `change()` rend déjà cette promesse (`codeStateControl.tsx:97-101`) ; on la
   * mémorise pour pouvoir terminer l'édition APRÈS son règlement.
   */
  const lastChangeRef = useRef<Promise<unknown> | undefined>(undefined);

  const inputValue = { ...props.value }.value;

  useEffect(() => {
    if (!touchRef.current) {
      setLocalInputValue(inputValue);
    }
  }, [inputValue]);

  useEffect(() => {
    if (!changeRef.current) return;

    setValidateState(
      textInputValidate({
        ...propsRef.current,
        value: {
          value: localInputValue,
        },
      })
    );
    changeRef.current = false;
  }, [localInputValue]);

  useEffect(() => {
    if (!touchRef.current) return;

    setValidateState(
      textInputValidate({
        ...propsRef.current,
        value: {
          value: localInputValue,
        },
      })
    );
  }, [props.customRule])

  const debouncedOnChangeRef = useRef(
    debounce(function (value: string, valueCtx: any) {
      const ret = propsRef.current.value.onChange(value) as unknown;
      // 🔌 `onChange` rend la promesse du `change()` natif. On la garde pour
      // savoir QUAND la valeur est réellement intégrée (et non seulement envoyée).
      lastChangeRef.current = ret instanceof Promise ? ret : undefined;
      propsRef.current.onEvent("change");
      changeRef.current = false;  // Reset after commit
    }, 100)
  );  

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setLocalInputValue(value);

    changeRef.current = true;
    // 🔌 Début d'édition : notifié UNE SEULE FOIS, au premier caractère.
    if (!touchRef.current) {
      touchRef.current = true;
      onEditingChangeRef.current?.(compNameRef.current, true);
    }
    debouncedOnChangeRef.current?.(value, propsRef.current.value);
  };

  const handleBlur = () => {
    const wasEditing = touchRef.current;
    debouncedOnChangeRef.current.flush?.();
    touchRef.current = false;
    propsRef.current.onEvent("blur");

    // 🔌 Fin d'édition — APRÈS l'intégration effective de la saisie.
    //
    // `flush()` vient d'appeler `onChange`, dont la promesse est dans
    // `lastChangeRef`. On ne signale la fin qu'une fois cette promesse RÉGLÉE :
    //   - résolue  → la valeur est intégrée au comp ;
    //   - rejetée  → elle ne l'est PAS ; on signale quand même (sinon le mode
    //                édition resterait bloqué), mais sans la considérer comme
    //                appliquée — c'est l'appelant qui décide quoi en faire.
    if (!wasEditing || !onEditingChangeRef.current) return;
    const notifyDone = () => onEditingChangeRef.current?.(compNameRef.current, false);
    const pending = lastChangeRef.current;
    lastChangeRef.current = undefined;
    if (pending) {
      pending.then(notifyDone, notifyDone);
    } else {
      notifyDone();
    }
  };

  // Cleanup refs on unmount
  useEffect(() => {
    return () => {
      changeRef.current = false;
      // 🔌 Si le comp est démonté EN COURS d'édition, l'abonné attendrait un
      // `false` qui n'arriverait jamais : il resterait bloqué en mode édition
      // pour tout le Studio. On notifie donc ici.
      //
      // ⚠️ On notifie AVANT de neutraliser les refs, et on n'écrit AUCUNE valeur
      // sur un comp qui n'existe plus.
      if (touchRef.current) {
        onEditingChangeRef.current?.(compNameRef.current, false);
      }
      touchRef.current = false;
      lastChangeRef.current = undefined;
      propsRef.current = null as any;
      debouncedOnChangeRef.current.cancel();
    };
  }, []);

  return [
    {
      ...textInputProps({
        ...props,
        value: {
          value: localInputValue,
        } as any,
      }),
      onChange: handleChange,
      onBlur: handleBlur,
    },
    validateState,
  ];
};

type TextInputComp = RecordConstructorToComp<typeof textInputChildren>;

export const TextInputBasicSection = (children: TextInputComp) => (
  <Section name={sectionNames.basic}>
    {children.defaultValue.propertyView({ label: trans("prop.defaultValue") })}
    {placeholderPropertyView(children)}
  </Section>
);

export const TextInputInteractionSection = (children: TextInputComp) => (
  <Section name={sectionNames.interaction}>
    {children.onEvent.getPropertyView()}
    {disabledPropertyView(children)}
    {showDataLoadingIndicatorsPropertyView(children as any)}
    {(children as any).tabIndex?.propertyView({ label: trans("prop.tabIndex") })}
  </Section>
);

export const TextInputValidationSection = (children: TextInputComp) => (
  <Section name={sectionNames.validation}>
    {requiredPropertyView(children)}
    {children.showValidationWhenEmpty.propertyView({label: trans("prop.showEmptyValidation")})}
    {children.validationType.propertyView({ label: trans("prop.textType") })}
    {valueInfoMap[children.validationType.getView()]?.extra === undefined &&
      regexPropertyView(children)}
    {minLengthPropertyView(children)}
    {maxLengthPropertyView(children)}
    {children.customRule.propertyView({})}
  </Section>
);

export function getStyle(style: InputLikeStyleType, labelStyle?: LabelStyleType) {
  return css`
    border-radius: ${style.radius};
    border-width: ${style.borderWidth};
    padding: ${style.padding};	
    // still use antd style when disabled
    &:not(.ant-input-disabled, .ant-input-affix-wrapper-disabled),
    input {
      color: ${style.text};
      font-size: ${style.textSize};
      font-weight: ${style.textWeight};
      font-family: ${style.fontFamily};
      font-style:${style.fontStyle};
      text-transform:${style.textTransform};
      text-decoration:${style.textDecoration};
      background-color: ${style.background};
      border-color: ${style.border};

      &:focus,
      &.ant-input-affix-wrapper-focused {
        border-color: ${style.accent};
      }

      &:hover {
        border-color: ${style.accent};
      }

      &::-webkit-input-placeholder {
        color: ${style.placeholder};
        opacity: 1;
      }

      &::-moz-placeholder {
        color: ${style.placeholder};
        opacity: 1;
      }

      &:-ms-input-placeholder {
        color: ${style.placeholder};
        opacity: 1;
      }

      &::placeholder {
        color: ${style.placeholder};
        opacity: 1;
      }

      .ant-input-show-count-suffix,
      .ant-input-prefix,
      .ant-input-suffix svg {
        opacity: 0.45;
        color: ${style.text};
      }

      .ant-input-clear-icon svg:hover {
        opacity: 0.65;
      }
    }
  `;
}

export const inputRefMethods = [
  ...refMethods<InputRef>([focusWithOptions, blurMethod, selectMethod, setSelectionRangeMethod]),
  {
    method: clickMethod,
    execute: (comp: MultiBaseComp<{ viewRef: RefControl<InputRef> }>, params: EvalParamType[]) =>
      comp.children.viewRef.viewRef?.input?.click(),
  },
  {
    method: setRangeTextMethod,
    execute: (comp: MultiBaseComp<{ viewRef: RefControl<InputRef> }>, params: EvalParamType[]) =>
      (comp.children.viewRef.viewRef?.input?.setRangeText as any)?.(...params),
  },
];

export function checkMentionListData(data: any) {
  if (data === "") return {}
  for (const key in data) {
    check(data[key], ["array"], key, (node) => {
      check(node, ["string"],);
      return node
    })
  }
  return data
}

// separate defaultValue and value for old components
export function fixOldInputCompData(oldData: any) {
  if (!oldData) return oldData;
  if (Boolean(oldData.value) && !Boolean(oldData.defaultValue)) {
    const value = oldData.value;
    return {
      ...oldData,
      defaultValue: value,
      value: '',
    };
  }
  return oldData;
}
