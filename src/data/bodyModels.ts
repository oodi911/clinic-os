import { BodyAnatomicalRegionId, BodyModelId } from '../types/clinic';

export interface BodyModelPreset {
  id: BodyModelId;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  proportions: {
    shoulderSpan: number;
    chestDepth: number;
    waistWidth: number;
    muscleTone: number;
    postureTint: string;
  };
}

export const BODY_MODEL_PRESETS: BodyModelPreset[] = [
  {
    id: 'standard-neutral',
    nameEn: 'Standard Clinical Adult (Musculoskeletal Neutral)',
    nameAr: 'النموذج السريري القياسي للبالغين (متوازن عضلياً وعظمياً)',
    descriptionEn:
      'Balanced anatomical proportions for general orthopedic, shoulder, lumbar, knee, and peripheral joint documentation.',
    descriptionAr:
      'نسب تشريحية متوازنة لتوثيق حالات العظام والكتف والفقرات القطنية والركبة والمفاصل الطرفية.',
    proportions: {
      shoulderSpan: 1.0,
      chestDepth: 1.0,
      waistWidth: 1.0,
      muscleTone: 1.0,
      postureTint: '#8FA9A5',
    },
  },
  {
    id: 'orthopedic-rehab',
    nameEn: 'Sports & Athletic Rehabilitation Model',
    nameAr: 'نموذج التأهيل الرياضي والإصابات الحركية',
    descriptionEn:
      'Emphasized upper-torso, shoulder girdle, and lower-limb joint landmarks for sports recovery & ACL documentation.',
    descriptionAr:
      'نموذج يبرز معالم الحزام الكتفي والأطراف السفلية لتوثيق تأهيل الرياضيين والرباط الصليبي.',
    proportions: {
      shoulderSpan: 1.12,
      chestDepth: 1.08,
      waistWidth: 0.94,
      muscleTone: 1.12,
      postureTint: '#7CA39D',
    },
  },
  {
    id: 'posture-spine',
    nameEn: 'Spine & Posture Assessment Model',
    nameAr: 'نموذج تقييم العمود الفقري والقوام',
    descriptionEn:
      'High-clarity cervical, thoracic, and lumbar spinal segmentation for disc, sciatica, and postural rehabilitation.',
    descriptionAr:
      'تقسيم واضح للفقرات العنقية والصدرية والقطنية لتوثيق الانزلاق الغضروفي وعرق النسا وتقويم القوام.',
    proportions: {
      shoulderSpan: 0.98,
      chestDepth: 0.96,
      waistWidth: 0.96,
      muscleTone: 0.95,
      postureTint: '#9DB3AE',
    },
  },
];

export const BODY_MODEL_OPTIONS = BODY_MODEL_PRESETS;

export interface AnatomicalRegionDef {
  id: BodyAnatomicalRegionId;
  labelEn: string;
  labelAr: string;
  side: 'center' | 'left' | 'right';
  groupEn: string;
  groupAr: string;
  defaultFocusView: 'front' | 'back';
}

export const ANATOMICAL_REGIONS: AnatomicalRegionDef[] = [
  {
    id: 'head_neck',
    labelEn: 'Head & Anterior Neck',
    labelAr: 'الرأس والرقبة الأمامية',
    side: 'center',
    groupEn: 'Head & Spine',
    groupAr: 'الرأس والعمود الفقري',
    defaultFocusView: 'front',
  },
  {
    id: 'cervical_spine',
    labelEn: 'Cervical Spine (C1–C7)',
    labelAr: 'الفقرات العنقية (C1–C7)',
    side: 'center',
    groupEn: 'Head & Spine',
    groupAr: 'الرأس والعمود الفقري',
    defaultFocusView: 'back',
  },
  {
    id: 'chest_thorax',
    labelEn: 'Anterior Thorax / Pectoral',
    labelAr: 'الصدر والقفص الصدري الأمامي',
    side: 'center',
    groupEn: 'Trunk',
    groupAr: 'الجذع',
    defaultFocusView: 'front',
  },
  {
    id: 'thoracic_spine',
    labelEn: 'Thoracic Spine & Scapular',
    labelAr: 'الفقرات الصدرية ولوحي الكتف',
    side: 'center',
    groupEn: 'Head & Spine',
    groupAr: 'الرأس والعمود الفقري',
    defaultFocusView: 'back',
  },
  {
    id: 'abdomen_core',
    labelEn: 'Abdominal & Anterior Core',
    labelAr: 'البطن وعضلات الجذع الأمامية',
    side: 'center',
    groupEn: 'Trunk',
    groupAr: 'الجذع',
    defaultFocusView: 'front',
  },
  {
    id: 'lumbar_spine',
    labelEn: 'Lumbar Spine / Lower Back (L1–S1)',
    labelAr: 'الفقرات القطنية وأسفل الظهر (L1–S1)',
    side: 'center',
    groupEn: 'Head & Spine',
    groupAr: 'الرأس والعمود الفقري',
    defaultFocusView: 'back',
  },
  {
    id: 'left_shoulder',
    labelEn: 'Left Shoulder / Rotator Cuff',
    labelAr: 'الكتف الأيسر / الكفة المدورة',
    side: 'left',
    groupEn: 'Upper Limb (Anatomical Left)',
    groupAr: 'الطرف العلوي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_shoulder',
    labelEn: 'Right Shoulder / Rotator Cuff',
    labelAr: 'الكتف الأيمن / الكفة المدورة',
    side: 'right',
    groupEn: 'Upper Limb (Anatomical Right)',
    groupAr: 'الطرف العلوي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_upper_arm',
    labelEn: 'Left Upper Arm',
    labelAr: 'العضد الأيسر',
    side: 'left',
    groupEn: 'Upper Limb (Anatomical Left)',
    groupAr: 'الطرف العلوي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_upper_arm',
    labelEn: 'Right Upper Arm',
    labelAr: 'العضد الأيمن',
    side: 'right',
    groupEn: 'Upper Limb (Anatomical Right)',
    groupAr: 'الطرف العلوي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_elbow',
    labelEn: 'Left Elbow',
    labelAr: 'المرفق الأيسر',
    side: 'left',
    groupEn: 'Upper Limb (Anatomical Left)',
    groupAr: 'الطرف العلوي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_elbow',
    labelEn: 'Right Elbow',
    labelAr: 'المرفق الأيمن',
    side: 'right',
    groupEn: 'Upper Limb (Anatomical Right)',
    groupAr: 'الطرف العلوي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_forearm_wrist',
    labelEn: 'Left Forearm, Wrist & Hand',
    labelAr: 'الساعد والمعصم واليد اليسرى',
    side: 'left',
    groupEn: 'Upper Limb (Anatomical Left)',
    groupAr: 'الطرف العلوي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_forearm_wrist',
    labelEn: 'Right Forearm, Wrist & Hand',
    labelAr: 'الساعد والمعصم واليد اليمنى',
    side: 'right',
    groupEn: 'Upper Limb (Anatomical Right)',
    groupAr: 'الطرف العلوي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_hip_glute',
    labelEn: 'Left Hip & Gluteus',
    labelAr: 'الورك والعضلة الألوية اليسرى',
    side: 'left',
    groupEn: 'Lower Limb (Anatomical Left)',
    groupAr: 'الطرف السفلي (يسار تشريحي)',
    defaultFocusView: 'back',
  },
  {
    id: 'right_hip_glute',
    labelEn: 'Right Hip & Gluteus',
    labelAr: 'الورك والعضلة الألوية اليمنى',
    side: 'right',
    groupEn: 'Lower Limb (Anatomical Right)',
    groupAr: 'الطرف السفلي (يمين تشريحي)',
    defaultFocusView: 'back',
  },
  {
    id: 'left_thigh',
    labelEn: 'Left Thigh / Hamstring & Quad',
    labelAr: 'الفخذ الأيسر (أمامي وخلفي)',
    side: 'left',
    groupEn: 'Lower Limb (Anatomical Left)',
    groupAr: 'الطرف السفلي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_thigh',
    labelEn: 'Right Thigh / Hamstring & Quad',
    labelAr: 'الفخذ الأيمن (أمامي وخلفي)',
    side: 'right',
    groupEn: 'Lower Limb (Anatomical Right)',
    groupAr: 'الطرف السفلي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_knee',
    labelEn: 'Left Knee Joint',
    labelAr: 'مفصل الركبة اليسرى',
    side: 'left',
    groupEn: 'Lower Limb (Anatomical Left)',
    groupAr: 'الطرف السفلي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_knee',
    labelEn: 'Right Knee Joint',
    labelAr: 'مفصل الركبة اليمنى',
    side: 'right',
    groupEn: 'Lower Limb (Anatomical Right)',
    groupAr: 'الطرف السفلي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'left_shin_calf',
    labelEn: 'Left Lower Leg & Calf',
    labelAr: 'الساق وعضلة السمانة اليسرى',
    side: 'left',
    groupEn: 'Lower Limb (Anatomical Left)',
    groupAr: 'الطرف السفلي (يسار تشريحي)',
    defaultFocusView: 'back',
  },
  {
    id: 'right_shin_calf',
    labelEn: 'Right Lower Leg & Calf',
    labelAr: 'الساق وعضلة السمانة اليمنى',
    side: 'right',
    groupEn: 'Lower Limb (Anatomical Right)',
    groupAr: 'الطرف السفلي (يمين تشريحي)',
    defaultFocusView: 'back',
  },
  {
    id: 'left_ankle_foot',
    labelEn: 'Left Ankle & Foot / Plantar',
    labelAr: 'الكاحل والقدم اليسرى',
    side: 'left',
    groupEn: 'Lower Limb (Anatomical Left)',
    groupAr: 'الطرف السفلي (يسار تشريحي)',
    defaultFocusView: 'front',
  },
  {
    id: 'right_ankle_foot',
    labelEn: 'Right Ankle & Foot / Plantar',
    labelAr: 'الكاحل والقدم اليمنى',
    side: 'right',
    groupEn: 'Lower Limb (Anatomical Right)',
    groupAr: 'الطرف السفلي (يمين تشريحي)',
    defaultFocusView: 'front',
  },
];

export const ANATOMICAL_REGION_MAP: Record<BodyAnatomicalRegionId, AnatomicalRegionDef> =
  Object.fromEntries(ANATOMICAL_REGIONS.map((r) => [r.id, r])) as Record<
    BodyAnatomicalRegionId,
    AnatomicalRegionDef
  >;

export function getRegionLabel(
  id: BodyAnatomicalRegionId,
  locale: 'en' | 'ar'
): string {
  const def = ANATOMICAL_REGION_MAP[id];
  if (!def) return id;
  return locale === 'ar' ? def.labelAr : def.labelEn;
}
