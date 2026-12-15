import "comps/comps/layout/navLayout";
import "comps/comps/layout/mobileTabLayout";

import cnchar from "cnchar";
import { trans } from "i18n";
import { remoteComp } from "./comps/remoteComp/remoteComp";
import {
  registerComp,
  type UICompType,
  type UICompManifest,
} from "./uiCompRegistry";
import { RemoteCompInfo } from "types/remoteComp";

import {
  AudioCompIcon,
  ButtonCompIcon,
  CardCompIcon,
  CalendarCompIcon,
  CarouselCompIcon,
  CascaderCompIcon,
  CheckboxCompIcon,
  ColorPickerCompIcon,
  CollapsibleContainerCompIcon,
  ColumnLayoutCompIcon,
  ContainerCompIcon,
  DateCompIcon,
  DateRangeCompIcon,
  DividerCompIcon,
  DropdownCompIcon,
  FileViewerCompIcon,
  FormCompIcon,
  GridCompIcon,
  ImageCompIcon,
  InputCompIcon,
  JsonExplorerCompIcon,
  LinkCompIcon,
  ListViewCompIcon,
  MultiSelectCompIcon,
  NavComIcon,
  NumberInputCompIcon,
  PasswordCompIcon,
  ProcessCircleCompIcon,
  ProgressCompIcon,
  QRCodeCompIcon,
  RadioCompIcon,
  RangeSliderCompIcon,
  RatingCompIcon,
  SegmentedCompIcon,
  SelectCompIcon,
  SignatureCompIcon,
  SliderCompIcon,
  SwitchCompIcon,
  TabbedContainerCompIcon,
  TableCompIcon,
  TextAreaCompIcon,
  TextCompIcon,
  TimeCompIcon,
  TimerCompIcon,
  TimeRangeCompIcon,
  ToggleButtonCompIcon,
  TransferCompIcon,
  TreeDisplayCompIcon,
  TreeSelectCompIcon,
  VideoCompIcon,
  TimeLineCompIcon,
  AutoCompleteCompIcon,
  ResponsiveLayoutCompIcon,
  SplitLayoutCompIcon,
  MermaidCompIcon,
  PageLayoutCompIcon,
  FloatingTextCompIcon,
  StepCompIcon,
  ShapesCompIcon,
  TagsCompIcon,
  FunnelChartCompIcon,
  HeatmapChartCompIcon,
  GaugeChartCompIcon,
  RadarChartCompIcon,
  TreemapChartCompIcon,
  PivotTableCompIcon,
  GanttCompIcon,
  PieChartCompIcon,
  BarChartCompIcon,
  LineChartCompIcon,
  ScatterChartCompIcon
} from "lowcoder-design";
import {} from "./comps/moduleComp/moduleComp";
import { TableComp } from "./comps/tableComp/tableComp";
import { defaultTableData } from "./comps/tableComp/mockTableComp";
import { defaultTableData as defaultTableLiteData } from "./comps/tableLiteComp/mockTableComp";
import { ContainerComp, defaultContainerData } from "./comps/containerComp/containerComp";
import { ColumnLayoutComp } from "./comps/columnLayout/columnLayout";
import { TabbedContainerComp } from "./comps/tabs/tabbedContainerComp";
import { ButtonComp } from "./comps/buttonComp/buttonComp";
import { TextComp } from "./comps/textComp";
import { SelectComp } from "./comps/selectInputComp/selectComp";
import { InputComp } from "./comps/textInputComp/inputComp";
import { TextAreaComp } from "./comps/textInputComp/textAreaComp";
import { AutoCompleteComp } from "./comps/autoCompleteComp/autoCompleteComp";
import {} from "./comps/avatar";
import {} from "./comps/avatarGroup";
import { DropdownComp } from "./comps/buttonComp/dropdownComp";
import {} from "./comps/buttonComp/floatButtonComp";
import { LinkComp } from "./comps/buttonComp/linkComp";
import {} from "./comps/buttonComp/scannerComp";
import { ToggleButtonComp } from "./comps/buttonComp/toggleButtonComp";
import { CarouselComp } from "./comps/carouselComp";
import {} from "./comps/commentComp/commentComp";
import { CardComp } from "./comps/containerComp/cardComp";
import {} from "./comps/customComp/customComp";
import { DatePickerComp, DateRangeComp } from "./comps/dateComp/dateComp";
import { TimePickerComp, TimeRangeComp } from "./comps/dateComp/timeComp";
import { DividerComp } from "./comps/dividerComp";
// ⚠️ P7.A / P7.B — composants LOCAUX (offline) : ces types étaient des
// composants distants (`remoteComp`) qui chargeaient leur code depuis un CDN.
// ⚠️ On enregistre les trois types MODERNES (bar/line/pie), pas le legacy
// `chart`, qui reste distant et n'est pas autorisé par la garde.
import { GbGanttComp } from "./comps/gbGanttComp";
import { GbCalendarComp } from "./comps/gbCalendarComp";
import { GbPivotTableComp } from "./comps/gbPivotTableComp";
import { GbFileViewerComp } from "./comps/gbFileViewerComp";
import { GbTableLiteComp } from "./comps/gbTableLiteComp";
import {
  GbBarChartComp,
  GbFunnelChartComp,
  GbGaugeChartComp,
  GbLineChartComp,
  GbPieChartComp,
  GbScatterChartComp,
  GbRadarChartComp,
  GbHeatmapChartComp,
  GbTreemapChartComp,
} from "./comps/gbChartComp";
import { GbMermaidComp } from "./comps/gbMermaidComp";
import { GbAttachmentsComp } from "./comps/gbAttachmentsComp";
import { GbAudioComp, GbVideoComp } from "./comps/gbMediaComps";
import {} from "./comps/fileComp/fileComp";
import {} from "./comps/fileViewerComp";
import { defaultFormData, FormComp } from "./comps/formComp/formComp";
import {} from "./comps/iconComp";
import {} from "./comps/iframeComp";
import { ImageComp } from "./comps/imageComp";
import {} from "./comps/jsonComp/jsonEditorComp";
import { JsonExplorerComp } from "./comps/jsonComp/jsonExplorerComp";
import {} from "./comps/jsonComp/jsonLottieComp";
import {} from "./comps/jsonSchemaFormComp/jsonSchemaFormComp";
import { ListViewComp, GridComp, defaultListViewData, defaultGridData } from "./comps/listViewComp";
import {} from "./comps/mediaComp/audioComp";
import { ColorPickerComp } from "./comps/mediaComp/colorPickerComp";
import {} from "./comps/mediaComp/videoComp";
import {} from "./comps/meetingComp/controlButton";
import { NavComp } from "./comps/navComp/navComp";
import { NumberInputComp } from "./comps/numberInputComp/numberInputComp";
import { RangeSliderComp } from "./comps/numberInputComp/rangeSliderComp";
import { SliderComp } from "./comps/numberInputComp/sliderComp";
import { defaultPageLayoutData, PageLayoutComp } from "./comps/containerComp/pageLayoutComp";
import { ProgressCircleComp } from "./comps/progressCircleComp";
import { ProgressComp } from "./comps/progressComp";
import { QRCodeComp } from "./comps/qrCodeComp";
import { RatingComp } from "./comps/ratingComp";
import { ResponsiveLayoutComp } from "./comps/responsiveLayout";
import {} from "./comps/richTextEditorComp";
import { CascaderWithDefault } from "./comps/selectInputComp/cascaderComp";
import { CheckboxComp } from "./comps/selectInputComp/checkboxComp";
import { MultiSelectComp } from "./comps/selectInputComp/multiSelectComp";
import { RadioComp } from "./comps/selectInputComp/radioComp";
import { SegmentedControlComp } from "./comps/selectInputComp/segmentedControl";
import { StepComp } from "./comps/selectInputComp/stepControl";
import { ShapeComp } from "./comps/shapeComp/shapeComp";
import { SignatureComp } from "./comps/signatureComp";
import { SplitLayoutComp } from "./comps/splitLayout";
import { SwitchComp } from "./comps/switchComp";
import {} from "./comps/textInputComp/mentionComp";
import { PasswordComp } from "./comps/textInputComp/passwordComp";
import { TimeLineComp } from "./comps/timelineComp/timelineComp";
import { TimerComp } from "./comps/timerComp";
import {} from "./comps/tourComp/tourComp";
import { transferComp } from "./comps/transferComp";
import { TreeComp } from "./comps/treeComp/treeComp";
import { TreeSelectComp } from "./comps/treeComp/treeSelectComp";
import {} from "./hooks/drawerComp";
import {} from "./hooks/modalComp";
import {} from "./hooks/toastComp";
import { defaultCollapsibleContainerData } from "./comps/containerComp/collapsibleContainerComp";
import { ContainerComp as FloatTextContainerComp } from "./comps/containerComp/textContainerComp";
import {} from "./comps/chatComp";
import {} from "./hooks/chatControllerComp";
import {} from "./comps/chatBoxComponent";
import { MultiTagsComp } from "./comps/tagsComp/tagsCompView";

type Registry = {
  [key in UICompType]?: UICompManifest;
};

const builtInRemoteComps: Omit<RemoteCompInfo, "compName"> = {
  // source: !!REACT_APP_BUNDLE_BUILTIN_PLUGIN ? "bundle" : "npm",
  source: "npm",
  isRemote: true,
  packageName: "lowcoder-comps",
};

export var uiCompMap: Registry = {
  // Dashboards

  // charts


  barChart: {
    name: trans("uiComp.barChartCompName"),
    enName: "Bar Chart",
    description: trans("uiComp.barChartCompDesc"),
    categories: ["dashboards"],
    icon: BarChartCompIcon,
    // ⚠️ P7.A — composant LOCAL : plus de chargement distant.
    comp: GbBarChartComp,
    keywords: trans("uiComp.barChartCompKeywords"),
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  lineChart: {
    name: trans("uiComp.lineChartCompName"),
    enName: "Line Chart",
    description: trans("uiComp.lineChartCompDesc"),
    categories: ["dashboards"],
    icon: LineChartCompIcon,
    // ⚠️ P7.A — composant LOCAL : plus de chargement distant.
    comp: GbLineChartComp,
    keywords: trans("uiComp.lineChartCompKeywords"),
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  pieChart: {
    name: trans("uiComp.pieChartCompName"),
    enName: "Pie Chart",
    description: trans("uiComp.piehartCompDesc"),
    categories: ["dashboards"],
    icon: PieChartCompIcon,
    // ⚠️ P7.A — composant LOCAL : plus de chargement distant.
    comp: GbPieChartComp,
    keywords: trans("uiComp.pieChartCompKeywords"),
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  scatterChart: {
    name: trans("uiComp.scatterChartCompName"),
    enName: "Scatter Chart",
    description: trans("uiComp.scatterChartCompDesc"),
    categories: ["dashboards"],
    icon: ScatterChartCompIcon,
    comp: GbScatterChartComp,
    keywords: trans("uiComp.scatterChartCompKeywords"),
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  funnelChart: {
    name: trans("uiComp.funnelChartCompName"),
    enName: "Funnel Chart",
    description: trans("uiComp.funnelChartCompDesc"),
    categories: ["dashboards"],
    icon: FunnelChartCompIcon,
    keywords: trans("uiComp.funnelChartCompKeywords"),
    comp: GbFunnelChartComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  gaugeChart: {
    name: trans("uiComp.gaugeChartCompName"),
    enName: "Gauge Chart",
    description: trans("uiComp.gaugeChartCompDesc"),
    categories: ["dashboards"],
    icon: GaugeChartCompIcon,
    keywords: trans("uiComp.gaugeChartCompKeywords"),
    comp: GbGaugeChartComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  heatmapChart: {
    name: trans("uiComp.heatmapChartCompName"),
    enName: "Heatmap Chart",
    description: trans("uiComp.heatmapChartCompDesc"),
    categories: ["dashboards"],
    icon: HeatmapChartCompIcon,
    keywords: trans("uiComp.heatmapChartCompKeywords"),
    comp: GbHeatmapChartComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  radarChart: {
    name: trans("uiComp.radarChartCompName"),
    enName: "Radar Chart",
    description: trans("uiComp.radarChartCompDesc"),
    categories: ["dashboards"],
    icon: RadarChartCompIcon,
    keywords: trans("uiComp.radarChartCompKeywords"),
    comp: GbRadarChartComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  treemapChart: {
    name: trans("uiComp.treemapChartCompName"),
    enName: "Treemap Chart",
    description: trans("uiComp.treemapChartCompDesc"),
    categories: ["dashboards"],
    icon: TreemapChartCompIcon,
    keywords: trans("uiComp.treemapChartCompKeywords"),
    comp: GbTreemapChartComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  // GeoMap


  table: {
    name: trans("uiComp.tableCompName"),
    enName: "Table",
    description: trans("uiComp.tableCompDesc"),
    categories: ["dashboards", "projectmanagement"],
    icon: TableCompIcon,
    keywords: trans("uiComp.tableCompKeywords"),
    comp: TableComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
    withoutLoading: true,
    defaultDataFn: defaultTableData,
  },

  tableLite: {
    name: trans("uiComp.tableLiteCompName"),
    enName: "Table Lite",
    description: trans("uiComp.tableLiteCompDesc"),
    categories: ["dashboards", "projectmanagement"],
    icon: TableCompIcon,
    keywords: trans("uiComp.tableLiteCompKeywords"),
    comp: GbTableLiteComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
    withoutLoading: true,
    defaultDataFn: defaultTableLiteData,
  },

  pivotTable: {
    name: trans("uiComp.pivotTableCompName"),
    enName: "pivotTable",
    description: trans("uiComp.pivotTableCompDesc"),
    categories: ["dashboards"],
    icon: PivotTableCompIcon,
    keywords: trans("uiComp.pivotTableCompKeywords"),
    comp: GbPivotTableComp,
    layoutInfo: {
      w: 12,
      h: 50,
    },
  },

  mermaid: {
    name: trans("uiComp.mermaidCompName"),
    enName: "Mermaid Charts",
    // ⚠️ P7.B — composant LOCAL : plus de chargement distant.
    comp: GbMermaidComp,
    description: trans("uiComp.mermaidCompDesc"),
    categories: ["dashboards"],
    icon: MermaidCompIcon,
    keywords: trans("uiComp.mermaidCompKeywords"),
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  timeline: {
    name: trans("uiComp.timelineCompName"),
    enName: "timeline",
    description: trans("uiComp.timelineCompDesc"),
    categories: ["dashboards"],
    icon: TimeLineCompIcon,
    keywords: trans("uiComp.timelineCompKeywords"),
    comp: TimeLineComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  // Layout

  responsiveLayout: {
    name: trans("uiComp.responsiveLayoutCompName"),
    enName: "Responsive Layout",
    description: trans("uiComp.responsiveLayoutCompDesc"),
    categories: ["layout"],
    icon: ResponsiveLayoutCompIcon,
    keywords: trans("uiComp.responsiveLayoutCompKeywords"),
    isContainer: true,
    comp: ResponsiveLayoutComp,
    withoutLoading: true,
    layoutInfo: {
      w: 24,
      h: 25,
      delayCollision: true,
    },
  },
  pageLayout: {
    name: trans("uiComp.pageLayoutCompName"),
    enName: "Page Layout Container",
    description: trans("uiComp.pageLayoutCompDesc"),
    categories: ["layout"],
    icon: PageLayoutCompIcon,
    keywords: trans("uiComp.pageLayoutCompKeywords"),
    isContainer: true,
    comp: PageLayoutComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 50,
      // static: true,
      delayCollision: true,
    },
    defaultDataFn: defaultPageLayoutData,
  },
  columnLayout: {
    name: "Column Layout",
    enName: "Column Layout",
    description: trans("uiComp.responsiveLayoutCompDesc"),
    categories: ["layout"],
    icon: ColumnLayoutCompIcon,
    keywords: trans("uiComp.responsiveLayoutCompKeywords"),
    isContainer: true,
    comp: ColumnLayoutComp,
    withoutLoading: true,
    layoutInfo: {
      w: 24,
      h: 25,
      delayCollision: true,
    },
  },
  splitLayout: {
    name: trans("uiComp.splitLayoutCompName"),
    enName: "Split Layout",
    description: trans("uiComp.splitLayoutCompDesc"),
    categories: ["layout"],
    icon: SplitLayoutCompIcon,
    keywords: trans("uiComp.splitLayoutCompKeywords"),
    isContainer: true,
    comp: SplitLayoutComp,
    withoutLoading: true,
    layoutInfo: {
      w: 24,
      h: 25,
      delayCollision: true,
    },
  },
  floatTextContainer: {
    name: trans("uiComp.floatTextContainerCompName"),
    enName: "Container",
    description: trans("uiComp.floatTextContainerCompDesc"),
    categories: ["layout"],
    icon: FloatingTextCompIcon,
    keywords: trans("uiComp.floatTextContainerCompKeywords"),
    isContainer: true,
    comp: FloatTextContainerComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 25,
      // static: true,
      delayCollision: true,
    },
    defaultDataFn: defaultContainerData,
  },
  card: {
    name: trans("uiComp.cardCompName"),
    enName: "card",
    icon: CardCompIcon,
    description: trans("uiComp.cardCompDesc"),
    categories: ["layout"],
    keywords: trans("uiComp.cardCompKeywords"),
    isContainer: true,
    comp: CardComp,
    layoutInfo: {
      h: 44,
      w: 6,
    },
  },
  tabbedContainer: {
    name: trans("uiComp.tabbedContainerCompName"),
    enName: "Tabbed Container",
    description: trans("uiComp.tabbedContainerCompDesc"),
    categories: ["layout"],
    icon: TabbedContainerCompIcon,
    keywords: trans("uiComp.tabbedContainerCompKeywords"),
    isContainer: true,
    comp: TabbedContainerComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 25,
      // static: true,
      delayCollision: true,
    },
  },
  collapsibleContainer: {
    name: trans("uiComp.collapsibleContainerCompName"),
    enName: "Collapsible Container",
    description: trans("uiComp.collapsibleContainerCompDesc"),
    categories: ["layout"],
    icon: CollapsibleContainerCompIcon,
    keywords: trans("uiComp.collapsibleContainerCompKeywords"),
    isContainer: true,
    comp: ContainerComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 25,
      // static: true,
      delayCollision: true,
    },
    defaultDataFn: defaultCollapsibleContainerData,
  },
  container: {
    name: trans("uiComp.containerCompName"),
    enName: "Container",
    description: trans("uiComp.containerCompDesc"),
    categories: ["layout"],
    icon: ContainerCompIcon,
    keywords: trans("uiComp.containerCompKeywords"),
    isContainer: true,
    comp: ContainerComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 25,
      // static: true,
      delayCollision: true,
    },
    defaultDataFn: defaultContainerData,
  },
  listView: {
    name: trans("uiComp.listViewCompName"),
    enName: "List View",
    icon: ListViewCompIcon,
    description: trans("uiComp.listViewCompDesc"),
    categories: ["layout"],
    keywords: trans("uiComp.listViewCompKeywords"),
    isContainer: true,
    comp: ListViewComp,
    layoutInfo: {
      w: 12,
      h: 40,
      delayCollision: true,
    },
    defaultDataFn: defaultListViewData,
  },
  grid: {
    name: trans("uiComp.gridCompName"),
    enName: "Grid",
    icon: GridCompIcon,
    description: trans("uiComp.gridCompDesc"),
    categories: ["layout"],
    keywords: trans("uiComp.gridCompKeywords"),
    isContainer: true,
    comp: GridComp,
    layoutInfo: {
      w: 12,
      h: 40,
      delayCollision: true,
    },
    defaultDataFn: defaultGridData,
  },
  multiTags: {
    name: trans("tags"),
    enName: "tags",
    description: "Desc of Tags",
    categories: ["layout"],
    icon: TagsCompIcon,
    keywords: trans("uiComp.floatButtonCompKeywords"),
    comp: MultiTagsComp,
    layoutInfo: {
      w: 9,
      h: 5,
    },
  },
  divider: {
    name: trans("uiComp.dividerCompName"),
    enName: "Divider",
    description: trans("uiComp.dividerCompDesc"),
    categories: ["layout"],
    icon: DividerCompIcon,
    keywords: trans("uiComp.dividerCompKeywords"),
    comp: DividerComp,
    layoutInfo: {
      w: 12,
      h: 1,
    },
  },
  navigation: {
    name: trans("uiComp.navigationCompName"),
    enName: "Navigation",
    description: trans("uiComp.navigationCompDesc"),
    icon: NavComIcon,
    categories: ["layout"],
    keywords: trans("uiComp.navigationCompKeywords"),
    comp: NavComp,
    layoutInfo: {
      w: 24,
      h: 5,
    },
  },
  step: {
    name: trans("uiComp.stepControlCompName"),
    enName: "Steps Control",
    description: trans("uiComp.stepControlCompDesc"),
    categories: ["layout"],
    icon: StepCompIcon,
    keywords: trans("uiComp.stepControlCompKeywords"),
    comp: StepComp,
    layoutInfo: {
      w: 19,
      h: 6,
    },
  },
  cascader: {
    name: trans("uiComp.cascaderCompName"),
    enName: "Cascader",
    description: trans("uiComp.cascaderCompDesc"),
    categories: ["layout"],
    icon: CascaderCompIcon,
    keywords: trans("uiComp.cascaderCompKeywords"),
    comp: CascaderWithDefault,
    layoutInfo: {
      w: 9,
      h: 5,
    },
  },
  link: {
    name: trans("uiComp.linkCompName"),
    enName: "Link",
    description: trans("uiComp.linkCompDesc"),
    categories: ["layout"],
    icon: LinkCompIcon,
    keywords: trans("uiComp.linkCompKeywords"),
    comp: LinkComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },

  // Scheduling

  calendar: {
    name: trans("uiComp.calendarCompName"),
    enName: "Calendar",
    description: trans("uiComp.calendarCompDesc"),
    categories: ["scheduling", "projectmanagement"],
    icon: CalendarCompIcon,
    keywords: trans("uiComp.calendarCompKeywords"),
    comp: GbCalendarComp,
    layoutInfo: {
      w: 19,
      h: 60,
    },
  },
  timer: {
    name: trans("uiComp.timerCompName"),
    enName: "timer",
    icon: TimerCompIcon,
    description: trans("uiComp.timerCompDesc"),
    categories: ["scheduling", "projectmanagement"],
    keywords: trans("uiComp.timerCompKeywords"),
    comp: TimerComp,
    layoutInfo: {
      h: 14,
      w: 6,
    },
  },

  // Meeting & Collaboration


  // added by Mousheng





  // Forms

  form: {
    name: trans("uiComp.formCompName"),
    enName: "Form",
    description: trans("uiComp.formCompDesc"),
    categories: ["forms"],
    icon: FormCompIcon,
    keywords: trans("uiComp.formCompKeywords"),
    isContainer: true,
    comp: FormComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 50,
      // static: true,
      delayCollision: true,
    },
    defaultDataFn: defaultFormData,
  },
  jsonExplorer: {
    name: trans("uiComp.jsonExplorerCompName"),
    enName: "JSON Explorer",
    description: trans("uiComp.jsonExplorerCompDesc"),
    categories: ["forms"],
    icon: JsonExplorerCompIcon,
    keywords: trans("uiComp.jsonExplorerCompKeywords"),
    comp: JsonExplorerComp,
    layoutInfo: {
      w: 12,
      h: 50,
    },
  },
  input: {
    name: trans("uiComp.inputCompName"),
    enName: "Input",
    description: trans("uiComp.inputCompDesc"),
    categories: ["forms"],
    icon: InputCompIcon,
    keywords: trans("uiComp.inputCompKeywords"),
    comp: InputComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  password: {
    name: trans("uiComp.passwordCompName"),
    enName: "Password",
    description: trans("uiComp.passwordCompDesc"),
    categories: ["forms"],
    icon: PasswordCompIcon,
    keywords: trans("uiComp.passwordCompKeywords"),
    comp: PasswordComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  numberInput: {
    name: trans("uiComp.numberInputCompName"),
    enName: "Number Input",
    description: trans("uiComp.numberInputCompDesc"),
    categories: ["forms"],
    icon: NumberInputCompIcon,
    keywords: trans("uiComp.numberInputCompKeywords"),
    comp: NumberInputComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  textArea: {
    name: trans("uiComp.textAreaCompName"),
    enName: "Text Area",
    description: trans("uiComp.textAreaCompDesc"),
    categories: ["forms"],
    icon: TextAreaCompIcon,
    keywords: trans("uiComp.textAreaCompKeywords"),
    comp: TextAreaComp,
    layoutInfo: {
      w: 6,
      h: 12,
    },
  },
  autocomplete: {
    name: trans("uiComp.autoCompleteCompName"),
    enName: "autoComplete",
    description: trans("uiComp.autoCompleteCompDesc"),
    categories: ["forms"],
    icon: AutoCompleteCompIcon,
    keywords: cnchar
      .spell(trans("uiComp.autoCompleteCompName"), "first", "low")
      .toString(),
    comp: AutoCompleteComp,
    //   lazyLoad: true,
    // compName: "AutoCompleteComp",
    // compPath: "comps/autoCompleteComp/autoCompleteComp",
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },
  switch: {
    name: trans("uiComp.switchCompName"),
    enName: "Switch",
    description: trans("uiComp.switchCompDesc"),
    categories: ["forms"],
    icon: SwitchCompIcon,
    keywords: trans("uiComp.switchCompKeywords"),
    comp: SwitchComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  checkbox: {
    name: trans("uiComp.checkboxCompName"),
    enName: "Checkbox",
    description: trans("uiComp.checkboxCompDesc"),
    categories: ["forms"],
    icon: CheckboxCompIcon,
    keywords: trans("uiComp.checkboxCompKeywords"),
    comp: CheckboxComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  radio: {
    name: trans("uiComp.radioCompName"),
    enName: "Radio",
    description: trans("uiComp.radioCompDesc"),
    categories: ["forms"],
    icon: RadioCompIcon,
    keywords: trans("uiComp.radioCompKeywords"),
    comp: RadioComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  date: {
    name: trans("uiComp.dateCompName"),
    enName: "Date",
    description: trans("uiComp.dateCompDesc"),
    categories: ["forms", "scheduling"],
    icon: DateCompIcon,
    keywords: trans("uiComp.dateCompKeywords"),
    comp: DatePickerComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  dateRange: {
    name: trans("uiComp.dateRangeCompName"),
    enName: "Date Range",
    description: trans("uiComp.dateRangeCompDesc"),
    categories: ["forms", "scheduling"],
    icon: DateRangeCompIcon,
    keywords: trans("uiComp.dateRangeCompKeywords"),
    comp: DateRangeComp,
    layoutInfo: {
      w: 12,
      h: 6,
    },
  },
  time: {
    name: trans("uiComp.timeCompName"),
    enName: "Time",
    description: trans("uiComp.timeCompDesc"),
    categories: ["forms", "scheduling"],
    icon: TimeCompIcon,
    keywords: trans("uiComp.timeCompKeywords"),
    comp: TimePickerComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  timeRange: {
    name: trans("uiComp.timeRangeCompName"),
    enName: "Time Range",
    categories: ["forms", "scheduling"],
    description: trans("uiComp.timeRangeCompDesc"),
    icon: TimeRangeCompIcon,
    keywords: trans("uiComp.timeRangeCompKeywords"),
    comp: TimeRangeComp,
    layoutInfo: {
      w: 12,
      h: 6,
    },
  },

  slider: {
    name: trans("uiComp.sliderCompName"),
    enName: "Slider",
    description: trans("uiComp.sliderCompDesc"),
    categories: ["forms"],
    icon: SliderCompIcon,
    keywords: trans("uiComp.sliderCompKeywords"),
    comp: SliderComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },
  rangeSlider: {
    name: trans("uiComp.rangeSliderCompName"),
    enName: "Range Slider",
    description: trans("uiComp.rangeSliderCompDesc"),
    categories: ["forms"],
    icon: RangeSliderCompIcon,
    keywords: trans("uiComp.rangeSliderCompKeywords"),
    comp: RangeSliderComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },

  button: {
    name: trans("uiComp.buttonCompName"),
    enName: "Button",
    description: trans("uiComp.buttonCompDesc"),
    categories: ["forms"],
    icon: ButtonCompIcon,
    keywords: trans("uiComp.buttonCompKeywords"),
    comp: ButtonComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
    withoutLoading: true,
  },
  dropdown: {
    name: trans("uiComp.dropdownCompName"),
    enName: "Dropdown",
    description: trans("uiComp.dropdownCompDesc"),
    categories: ["forms"],
    icon: DropdownCompIcon,
    keywords: trans("uiComp.dropdownCompKeywords"),
    comp: DropdownComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },
  toggleButton: {
    name: trans("uiComp.toggleButtonCompName"),
    enName: "Toggle Button",
    description: trans("uiComp.toggleButtonCompDesc"),
    categories: ["forms"],
    icon: ToggleButtonCompIcon,
    keywords: trans("uiComp.toggleButtonCompKeywords"),
    comp: ToggleButtonComp,
    layoutInfo: {
      w: 3,
      h: 6,
    },
  },
  segmentedControl: {
    name: trans("uiComp.segmentedControlCompName"),
    enName: "Segmented Control",
    description: trans("uiComp.segmentedControlCompDesc"),
    categories: ["forms"],
    icon: SegmentedCompIcon,
    keywords: trans("uiComp.segmentedControlCompKeywords"),
    comp: SegmentedControlComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },

  rating: {
    name: trans("uiComp.ratingCompName"),
    enName: "Rating",
    description: trans("uiComp.ratingCompDesc"),
    categories: ["forms"],
    icon: RatingCompIcon,
    keywords: trans("uiComp.ratingCompKeywords"),
    comp: RatingComp,
    layoutInfo: {
      w: 6,
      h: 6,
    },
  },

  // Project Management

  ganttChart: {
    name: trans("uiComp.ganttChartCompName"),
    enName: "ganttChart",
    description: trans("uiComp.ganttChartCompDesc"),
    categories: ["projectmanagement"],
    icon: GanttCompIcon,
    keywords: trans("uiComp.ganttChartCompKeywords"),
    comp: GbGanttComp,
    layoutInfo: {
      w: 20,
      h: 60,
    },
  },


  progress: {
    name: trans("uiComp.progressCompName"),
    enName: "Progress",
    description: trans("uiComp.progressCompDesc"),
    categories: ["dashboards", "projectmanagement"],
    icon: ProgressCompIcon,
    keywords: trans("uiComp.progressCompKeywords"),
    comp: ProgressComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },
  progressCircle: {
    name: trans("uiComp.progressCircleCompName"),
    enName: "Process Circle",
    description: trans("uiComp.progressCircleCompDesc"),
    categories: ["dashboards", "projectmanagement"],
    icon: ProcessCircleCompIcon,
    keywords: trans("uiComp.progressCircleCompKeywords"),
    comp: ProgressCircleComp,
    layoutInfo: {
      w: 6,
      h: 20,
    },
  },

  // Document handling

  fileViewer: {
    name: trans("uiComp.fileViewerCompName"),
    enName: "File Viewer",
    description: trans("uiComp.fileViewerCompDesc"),
    categories: ["documents"],
    icon: FileViewerCompIcon,
    keywords: trans("uiComp.fileViewerCompKeywords"),
    comp: GbFileViewerComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  // Multimedia

  image: {
    name: trans("uiComp.imageCompName"),
    enName: "Image",
    description: trans("uiComp.imageCompDesc"),
    categories: ["multimedia"],
    icon: ImageCompIcon,
    keywords: trans("uiComp.imageCompKeywords"),
    comp: ImageComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  carousel: {
    name: trans("uiComp.carouselCompName"),
    enName: "Carousel",
    description: trans("uiComp.carouselCompDesc"),
    categories: ["multimedia"],
    icon: CarouselCompIcon,
    keywords: trans("uiComp.drawerCompKeywords"),
    comp: CarouselComp,
    withoutLoading: true,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },

  shape: {
    name: trans("uiComp.shapeCompName"),
    enName: "Shape",
    description: trans("uiComp.shapeCompDesc"),
    categories: ["multimedia", "dashboards"],
    icon: ShapesCompIcon,
    keywords: trans("uiComp.shapeCompKeywords"),
    comp: ShapeComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },


  // added by Mousheng
  colorPicker: {
    name: trans("uiComp.colorPickerCompName"),
    enName: "colorPicker",
    description: trans("uiComp.colorPickerCompDesc"),
    categories: ["multimedia"],
    icon: ColorPickerCompIcon,
    keywords: trans("uiComp.colorPickerCompKeywords"),
    comp: ColorPickerComp,
  },

  // item Handling

  qrCode: {
    name: trans("uiComp.qrCodeCompName"),
    enName: "QR Code",
    description: trans("uiComp.qrCodeCompDesc"),
    categories: ["itemHandling", "documents"],
    icon: QRCodeCompIcon,
    keywords: trans("uiComp.qrCodeCompKeywords"),
    comp: QRCodeComp,
    layoutInfo: {
      w: 6,
      h: 32,
    },
  },
  signature: {
    name: trans("uiComp.signatureCompName"),
    enName: "Signature",
    description: trans("uiComp.signatureCompDesc"),
    categories: ["itemHandling"],
    icon: SignatureCompIcon,
    keywords: trans("uiComp.signatureCompKeywords"),
    comp: SignatureComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  select: {
    name: trans("uiComp.selectCompName"),
    enName: "Select",
    description: trans("uiComp.selectCompDesc"),
    categories: ["forms", "itemHandling"],
    icon: SelectCompIcon,
    keywords: trans("uiComp.selectCompKeywords"),
    comp: SelectComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },
  multiSelect: {
    name: trans("uiComp.multiSelectCompName"),
    enName: "Multiselect",
    description: trans("uiComp.multiSelectCompDesc"),
    categories: ["forms", "itemHandling"],
    icon: MultiSelectCompIcon,
    keywords: trans("uiComp.multiSelectCompKeywords"),
    comp: MultiSelectComp,
    layoutInfo: {
      w: 6,
      h: 5,
    },
  },
  tree: {
    name: trans("uiComp.treeCompName"),
    enName: "Tree",
    description: trans("uiComp.treeCompDesc"),
    categories: ["layout", "itemHandling", "documents"],
    icon: TreeDisplayCompIcon,
    keywords: trans("uiComp.treeCompKeywords"),
    comp: TreeComp,
    layoutInfo: {
      w: 12,
      h: 40,
    },
  },
  treeSelect: {
    name: trans("uiComp.treeSelectCompName"),
    enName: "Tree Select",
    description: trans("uiComp.treeSelectCompDesc"),
    categories: ["layout", "itemHandling", "documents"],
    icon: TreeSelectCompIcon,
    keywords: trans("uiComp.treeSelectCompKeywords"),
    comp: TreeSelectComp,
    layoutInfo: {
      w: 12,
      h: 5,
    },
  },
  transfer: {
    name: trans("uiComp.transferName"),
    enName: "transfer",
    icon: TransferCompIcon,
    description: trans("uiComp.transferDesc"),
    categories: ["itemHandling", "documents"],
    keywords: trans("uiComp.transferKeywords"),
    comp: transferComp,
    layoutInfo: {
      w: 12,
      h: 50,
    },
  },

  // Integration


  // mixed

  text: {
    name: trans("uiComp.textCompName"),
    enName: "Text",
    description: trans("uiComp.textCompDesc"),
    categories: ["dashboards", "layout", "multimedia"],
    icon: TextCompIcon,
    keywords: trans("uiComp.textCompKeywords"),
    comp: TextComp,
    layoutInfo: {
      w: 6,
      h: 24,
    },
  },
  // ⚠️ P7.10 — pièces jointes : Query + colonne `Attachments` ; le jeton et
  // les métadonnées sont lus au runtime, jamais stockés dans le DSL.
  gbAudio: {
    name: "Audio (GristBlocks)",
    enName: "Audio",
    description: "Lecteur audio HTML5, sans chargement paresseux",
    categories: ["multimedia"],
    icon: AudioCompIcon,
    keywords: "audio son lecteur",
    comp: GbAudioComp,
    layoutInfo: { w: 6, h: 5 },
  },
  gbVideo: {
    name: "Vidéo (GristBlocks)",
    enName: "Video",
    description: "Lecteur vidéo HTML5, sans chargement paresseux",
    categories: ["multimedia"],
    icon: VideoCompIcon,
    keywords: "video lecteur",
    comp: GbVideoComp,
    layoutInfo: { w: 8, h: 6 },
  },
  gbAttachments: {
    name: "Pièces jointes (GristBlocks)",
    enName: "Attachments",
    description: "Images et documents d'une colonne Attachments Grist",
    categories: ["dashboards"],
    icon: FileViewerCompIcon,
    keywords: "pièces jointes attachments images documents fichiers",
    comp: GbAttachmentsComp,
    layoutInfo: { w: 12, h: 24 },
  },
};

export function loadComps() {
  if (!uiCompMap) return;
  const entries = Object.entries(uiCompMap);
  for (const [compType, manifest] of entries) {
    registerComp(compType as UICompType, manifest);
  }
}
