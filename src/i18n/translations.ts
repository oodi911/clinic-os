import {
  AppointmentStatus,
  ClinicLocation,
  ClinicalProgressNote,
  ConnectivityStatus,
  Invoice,
  MedicalDocument,
  PaymentMethod,
  PaymentTransaction,
  RefundChannel,
  ScreenId,
  SyncEntityType,
  SyncOperationStatus,
  SyncOperationType,
  TherapistStatus,
  TreatmentRoom,
  UserRole,
  VisitType,
} from '../types/clinic';

import type { PermissionAction, PermissionModule } from '../utils/permissions';

export type AppLocale = 'en' | 'ar';

export const SCREEN_TITLES_BY_LOCALE: Record<
  AppLocale,
  Record<ScreenId, { title: string; subtitle: string }>
> = {
  en: {
    overview: {
      title: 'Clinic Operations Overview',
      subtitle:
        'Live clinic KPIs, appointment flow, therapist performance, revenue metrics, and pending alerts',
    },
    reception: {
      title: 'Physiotherapy Reception & Queue',
      subtitle:
        "Today's appointments, check-in desk, treatment room availability, and walk-in intake",
    },
    appointments: {
      title: 'Appointments & Room Scheduling',
      subtitle:
        'Daily and weekly calendars across Room 1, Room 2, and Home Visits with conflict detection',
    },
    patients: {
      title: 'Patients & Medical Records (EMR)',
      subtitle:
        "Patient directory, today's sessions, 3D body annotation, VAS pain tracking, and clinical documents",
    },
    'doctor-workspace': {
      title: 'Clinician Workspace',
      subtitle:
        'Assigned patient queue, rapid session documentation, VAS progress tracking, and treatment plans',
    },
    sessions: {
      title: 'Treatment Sessions Workspace',
      subtitle:
        'Session execution, therapist notes, 3D anatomical annotation, and remaining package sessions',
    },
    cashier: {
      title: 'Cashier & Session Settlement',
      subtitle:
        'Collect payments for completed treatment sessions, verify linked invoices, and issue official receipts',
    },
    custody: {
      title: 'Employee Cash Custody & Handover',
      subtitle:
        'Separate shift cash drawers, handover reconciliation, surplus/shortage tracking, and daily closing',
    },
    financials: {
      title: 'Financial Management & Packages',
      subtitle:
        'Invoices, patient payments, Cash & InstaPay refunds with receipts, and daily & monthly reports',
    },
    users: {
      title: 'Staff, Roles & Permissions',
      subtitle:
        'Manage staff accounts, role assignments, delegated permissions, and password resets',
    },
    audit: {
      title: 'Security & Audit Log',
      subtitle:
        'Immutable audit trail for authentication, financial transactions, clinical records, and configuration changes',
    },
    settings: {
      title: 'Clinic OS Settings',
      subtitle:
        '3D body model configuration, display contrast, operational grid density, backups, offline sync, and language',
    },
    monitoring: {
      title: 'Technical Monitoring Center',
      subtitle:
        'Real-time backend SQLite health, backup status, IndexedDB & Web Crypto telemetry, sync queue, and issues',
    },
  },
  ar: {
    overview: {
      title: 'نظرة عامة على عمليات العيادة',
      subtitle:
        'مؤشرات الأداء الحية، تدفق المواعيد، أداء الأخصائيين، ملخص الإيرادات، والتنبيهات الفورية',
    },
    reception: {
      title: 'استقبال العلاج الطبيعي وقائمة الانتظار',
      subtitle:
        'مواعيد اليوم، مكتب تسجيل الحضور، توفر غرف العلاج، واستقبال الحالات الفورية',
    },
    appointments: {
      title: 'إدارة المواعيد وجدولة الغرف',
      subtitle:
        'التقويم اليومي والأسبوعي لغرفة 1 وغرفة 2 والزيارات المنزلية مع كشف التعارضات',
    },
    patients: {
      title: 'المرضى والسجل الطبي الإلكتروني',
      subtitle:
        'دليل المرضى، جلسات اليوم، التوثيق التشريحي ثلاثي الأبعاد، مؤشر الألم (VAS)، والمستندات الطبية',
    },
    'doctor-workspace': {
      title: 'مساحة عمل الطبيب والأخصائي',
      subtitle:
        'قائمة المرضى المسندين، التوثيق السريع للجلسات، متابعة مقياس الألم (VAS)، والخطط العلاجية',
    },
    sessions: {
      title: 'مساحة عمل جلسات العلاج',
      subtitle:
        'تنفيذ الجلسات، ملاحظات الأخصائي، التحديد ثلاثي الأبعاد لمناطق الألم، والجلسات المتبقية في الباقة',
    },
    cashier: {
      title: 'الكاشير وتحصيل الجلسات',
      subtitle:
        'تحصيل مدفوعات الجلسات العلاجية المكتملة، مراجعة الفواتير المرتبطة، وإصدار الإيصالات الرسمية',
    },
    custody: {
      title: 'العهدة النقدية للموظفين والتسليم',
      subtitle:
        'أدراج النقدية المستقلة لكل مناوبة، تسوية التسليم، رصد الزيادة والعجز، والإغلاق اليومي',
    },
    financials: {
      title: 'الإدارة المالية والباقات العلاجية',
      subtitle:
        'الفواتير، مدفوعات المرضى، الاستردادات النقدية وعبر InstaPay مع الإيصالات، والتقارير اليومية والشهرية',
    },
    users: {
      title: 'الموظفون والأدوار والصلاحيات',
      subtitle:
        'إدارة حسابات الموظفين، تعيين الأدوار، تفويض الصلاحيات، وإعادة تعيين كلمات المرور',
    },
    audit: {
      title: 'سجل الأمان والتدقيق',
      subtitle:
        'سجل تدقيق محفوظ لعمليات تسجيل الدخول والمدفوعات والسجلات الطبية وتغييرات الإعدادات',
    },
    settings: {
      title: 'إعدادات Clinic OS',
      subtitle:
        'اختيار نموذج الجسم ثلاثي الأبعاد، تباين العرض، كثافة الجداول، النسخ الاحتياطي، المزامنة، ولغة الواجهة',
    },
    monitoring: {
      title: 'مركز المراقبة التقنية للنظام',
      subtitle:
        'حالة الخادم وقاعدة SQLite، حالة النسخ الاحتياطي، قياسات IndexedDB والتشفير، المزامنة، وإدارة الأعطال',
    },
  },
};

export function translateBranch(
  branch: ClinicLocation,
  locale: AppLocale
): string {
  if (locale === 'en') return branch;
  switch (branch) {
    case 'Main Physiotherapy Clinic':
      return 'العيادة الرئيسية للعلاج الطبيعي';
    case 'Westside Rehab Annex':
      return 'فرع إعادة التأهيل الغربي';
    case 'Home Care Outreach':
      return 'قسم الرعاية المنزلية';
    default:
      return branch;
  }
}

export function translateRoom(
  room: TreatmentRoom | string,
  locale: AppLocale
): string {
  if (locale === 'en') return room;
  if (room === 'Room 1') return 'غرفة 1';
  if (room === 'Room 2') return 'غرفة 2';
  if (room === 'Home Visit') return 'زيارة منزلية';
  return room;
}

export function translateVisitType(type: VisitType, locale: AppLocale): string {
  if (locale === 'en') return type;
  return type === 'Home Visit' ? 'زيارة منزلية' : 'داخل العيادة';
}

export function translateAppointmentStatus(
  status: AppointmentStatus,
  locale: AppLocale
): string {
  if (locale === 'en') {
    const map: Record<AppointmentStatus, string> = {
      waiting: 'Waiting Queue',
      'checked-in': 'Checked-in',
      'in-session': 'In Session',
      scheduled: 'Scheduled',
      confirmed: 'Confirmed',
      late: 'Running Late — Coming',
      completed: 'Completed',
      cancelled: 'Cancelled',
    };
    return map[status];
  }
  const map: Record<AppointmentStatus, string> = {
    waiting: 'قائمة الانتظار',
    'checked-in': 'تم تسجيل الحضور',
    'in-session': 'في الجلسة',
    scheduled: 'مجدول',
    confirmed: 'مؤكد',
    late: 'متأخر',
    completed: 'مكتمل',
    cancelled: 'ملغي',
  };
  return map[status];
}

export function translateTherapistStatus(
  status: TherapistStatus,
  locale: AppLocale
): string {
  return translateTherapistLiveStatus(status, locale);
}

export function translateTherapistLiveStatus(
  status: TherapistStatus,
  locale: AppLocale
): string {
  if (locale === 'en') {
    const map: Record<TherapistStatus, string> = {
      available: 'Available / In Clinic',
      'in-session': 'In Treatment Session',
      'home-visit': 'Out on Home Visit',
      'off-duty': 'Charting / Off-Duty',
    };
    return map[status];
  }
  const map: Record<TherapistStatus, string> = {
    available: 'متاح داخل العيادة',
    'in-session': 'في جلسة علاجية',
    'home-visit': 'في زيارة منزلية',
    'off-duty': 'تسجيل الملاحظات / خارج الدوام',
  };
  return map[status];
}

export function getTherapistStatusHelper(
  status: TherapistStatus,
  locale: AppLocale
): string {
  if (locale === 'en') {
    const map: Record<TherapistStatus, string> = {
      available: 'Ready in clinic for appointments and walk-ins',
      'in-session': 'Currently treating a patient in a session',
      'home-visit': 'Off-site on home visit; blocked for in-clinic bookings',
      'off-duty': 'Charting or off shift; unavailable for new bookings',
    };
    return map[status];
  }
  const map: Record<TherapistStatus, string> = {
    available: 'جاهز داخل العيادة لاستقبال المواعيد والحضور الفوري',
    'in-session': 'يعالج مريضاً حالياً في جلسة علاجية',
    'home-visit': 'خارج العيادة في زيارة منزلية؛ لا يُحجز لمواعيد داخل العيادة',
    'off-duty': 'في وقت التوثيق أو خارج الدوام؛ غير متاح للحجز',
  };
  return map[status];
}

export function translateUserRole(role: UserRole, locale: AppLocale): string {
  if (locale === 'en') {
    const map: Record<UserRole, string> = {
      owner: 'Super Admin / Owner',
      admin: 'Clinic Operations Admin',
      cashier: 'Cashier',
      receptionist: 'Receptionist',
      therapist: 'Therapist',
      hr: 'Human Resources (HR)',
      it_support: 'IT Support',
      doctor: 'Doctor',
      doctor_assistant: 'Doctor Assistant',
      accountant: 'Accountant',
    };
    return map[role] ?? role;
  }
  const map: Record<UserRole, string> = {
    owner: 'المدير الأعلى / المالك',
    admin: 'مدير تشغيل العيادة',
    cashier: 'أمين الصندوق',
    receptionist: 'موظف الاستقبال',
    therapist: 'أخصائي العلاج الطبيعي',
    hr: 'الموارد البشرية',
    it_support: 'الدعم التقني',
    doctor: 'طبيب',
    doctor_assistant: 'مساعد طبيب',
    accountant: 'محاسب',
  };
  return map[role] ?? role;
}

export function translatePaymentMethod(
  method: PaymentMethod | string,
  locale: AppLocale
): string {
  if (locale === 'en') return method;
  const map: Record<string, string> = {
    Cash: 'نقدي',
    Card: 'بطاقة',
    'Bank Transfer': 'تحويل بنكي',
    Insurance: 'تأمين طبي',
    InstaPay: 'إنستاباي',
    Split: 'دفع مقسم',
  };
  return map[method] ?? method;
}

export function translateRefundChannel(
  channel: RefundChannel,
  locale: AppLocale
): string {
  if (locale === 'en') {
    return channel === 'Cash' ? 'Cash Refund' : 'InstaPay Refund';
  }
  return channel === 'Cash' ? 'استرداد نقدي' : 'استرداد عبر InstaPay';
}

export function translateInvoiceStatus(
  status: Invoice['status'],
  locale: AppLocale
): string {
  if (locale === 'en') return status;
  const map: Record<Invoice['status'], string> = {
    Paid: 'مدفوع',
    Partial: 'جزئي',
    Unpaid: 'غير مدفوع',
    Refunded: 'مسترد',
  };
  return map[status];
}

export function translateTxType(
  type: PaymentTransaction['type'],
  locale: AppLocale
): string {
  if (locale === 'en') return type;
  return type === 'Payment' ? 'دفعة' : 'استرداد';
}

export function translateNoteType(
  noteType: ClinicalProgressNote['noteType'],
  locale: AppLocale
): string {
  if (locale === 'en') return noteType;
  const map: Record<ClinicalProgressNote['noteType'], string> = {
    'Initial Assessment': 'تقييم أولي',
    'Session Note': 'ملاحظة جلسة',
    'Progress Review': 'مراجعة التقدم',
  };
  return map[noteType];
}

export function translateDocCategory(
  category: MedicalDocument['category'],
  locale: AppLocale
): string {
  if (locale === 'en') return category;
  const map: Record<MedicalDocument['category'], string> = {
    Referral: 'تحويل طبي',
    'Imaging / X-Ray': 'أشعة سينية / تصوير',
    'MRI Report': 'تقرير رنين مغناطيسي',
    'Consent Form': 'نموذج موافقة',
    'Discharge Summary': 'ملخص خروج',
    'InstaPay Refund Proof': 'إثبات تحويل استرداد InstaPay',
  };
  return map[category];
}

export function translateSex(sex: 'F' | 'M' | 'X', locale: AppLocale): string {
  if (locale === 'en') return sex;
  if (sex === 'F') return 'أنثى';
  if (sex === 'M') return 'ذكر';
  return 'أخرى';
}

export function translateEmployeeRole(role: string, locale: AppLocale): string {
  if (locale === 'en') return role;
  const map: Record<string, string> = {
    'Lead Receptionist': 'رئيسة الاستقبال',
    'Evening Front Desk': 'موظف الاستقبال المسائي',
    'Clinic Director & Senior PT': 'مديرة العيادة وأخصائية العلاج الطبيعي الأولى',
    'Clinic Operations Admin': 'مدير تشغيل العيادة',
    'Lead Physiotherapist': 'أخصائية العلاج الطبيعي الأولى',
    'Senior Sports PT': 'أخصائي إصابات الملاعب الأول',
    'Rehab Specialist (Home Visits)': 'أخصائية إعادة التأهيل (الزيارات المنزلية)',
    Physiotherapist: 'أخصائي علاج طبيعي',
  };
  return map[role] ?? role;
}

const WEEK_DAY_AR: Record<string, { label: string; shortDay: string }> = {
  '2026-11-14': { label: 'السبت، 14 نوفمبر (اليوم)', shortDay: 'السبت 14' },
  '2026-11-15': { label: 'الأحد، 15 نوفمبر', shortDay: 'الأحد 15' },
  '2026-11-16': { label: 'الإثنين، 16 نوفمبر', shortDay: 'الإثنين 16' },
  '2026-11-17': { label: 'الثلاثاء، 17 نوفمبر', shortDay: 'الثلاثاء 17' },
  '2026-11-18': { label: 'الأربعاء، 18 نوفمبر', shortDay: 'الأربعاء 18' },
};

export function translateWeekDay(
  day: { date: string; label: string; shortDay: string },
  locale: AppLocale
): { label: string; shortDay: string } {
  if (locale === 'en') return { label: day.label, shortDay: day.shortDay };
  return WEEK_DAY_AR[day.date] ?? { label: day.label, shortDay: day.shortDay };
}

const PACKAGE_NAME_AR: Record<string, string> = {
  '12-Session Post-Op Orthopedic Package': 'باقة 12 جلسة لتأهيل العظام بعد العمليات',
  '8-Session Spine & Posture Rehab': 'باقة 8 جلسات لتأهيل العمود الفقري والقوام',
  '6-Session Home Visit Mobility Plan': 'خطة 6 جلسات منزلية لتحسين الحركة',
  'Single Physiotherapy Session / Assessment': 'جلسة علاج طبيعي فردية / تقييم',
};

const PACKAGE_DESC_AR: Record<string, string> = {
  'Comprehensive manual therapy, progressive loading, and ROM milestones.':
    'علاج يدوي شامل، تحميل تدريجي، ومتابعة مراحل استعادة المدى الحركي.',
  'Lumbar stabilization, McKenzie protocol, and ergonomic coaching.':
    'تثبيت الفقرات القطنية، بروتوكول ماكنزي، وتوجيهات الوضعية السليمة.',
  'In-home gait training, balance recovery, and caregiver instruction.':
    'تدريب المشي بالمنزل، استعادة التوازن، وتوجيه مقدم الرعاية.',
  'One-time diagnostic evaluation or standalone treatment visit.':
    'تقييم تشخيصي لمرة واحدة أو جلسة علاجية مستقلة.',
};

export function translatePackageName(name: string, locale: AppLocale): string {
  if (locale === 'en') return name;
  return PACKAGE_NAME_AR[name] ?? name;
}

export function translatePackageDesc(desc: string, locale: AppLocale): string {
  if (locale === 'en') return desc;
  return PACKAGE_DESC_AR[desc] ?? desc;
}

export function translateConnectivityShort(
  status: ConnectivityStatus,
  pendingSyncCount: number,
  conflictCount: number,
  locale: AppLocale
): string {
  if (locale === 'en') {
    if (status === 'online') return 'Online';
    if (status === 'offline') {
      return pendingSyncCount > 0 ? `Offline (${pendingSyncCount})` : 'Offline';
    }
    if (status === 'pending-sync') {
      return `Pending Sync (${pendingSyncCount})`;
    }
    return conflictCount > 0
      ? `Sync Conflict (${conflictCount})`
      : 'Synchronization Error';
  }
  if (status === 'online') return 'متصل';
  if (status === 'offline') {
    return pendingSyncCount > 0
      ? `غير متصل (${pendingSyncCount})`
      : 'غير متصل';
  }
  if (status === 'pending-sync') {
    return `بانتظار المزامنة (${pendingSyncCount})`;
  }
  return conflictCount > 0
    ? `تعارض مزامنة (${conflictCount})`
    : 'خطأ في المزامنة';
}

export function translateSyncOpStatus(
  status: SyncOperationStatus,
  locale: AppLocale
): string {
  if (locale === 'en') {
    return status === 'blocked' ? 'Blocked' : status;
  }
  const map: Record<SyncOperationStatus, string> = {
    pending: 'قيد الانتظار',
    syncing: 'جارٍ المزامنة',
    synced: 'تمت المزامنة',
    conflict: 'تعارض',
    blocked: 'موقوف',
    error: 'خطأ',
  };
  return map[status];
}

export function translateSyncEntityAction(
  entityType: SyncEntityType,
  operationType: SyncOperationType,
  locale: AppLocale
): string {
  if (locale === 'en') return `${entityType}.${operationType}`;
  const entities: Record<SyncEntityType, string> = {
    patient: 'مريض',
    appointment: 'موعد',
    treatment_plan: 'خطة علاجية',
    treatment_plan_version: 'إصدار خطة علاجية',
    treatment_session: 'جلسة علاج',
    medical_attachment: 'مرفق طبي',
    body_annotation: 'تحديد تشريحي 3D',
    invoice: 'فاتورة',
    payment: 'دفعة مالية',
    payment_method: 'طريقة دفع',
    cash_custody: 'عهدة نقدية',
    cash_handover: 'تسليم نقدي',
    collection_request: 'طلب تحصيل',
    clinic_settings: 'إعدادات العيادة',
    user: 'حساب موظف',
  };
  const ops: Record<SyncOperationType, string> = {
    create: 'إنشاء',
    update: 'تحديث',
    status_change: 'تغيير حالة',
  };
  return `${entities[entityType]} · ${ops[operationType]}`;
}

export function translatePermissionAction(
  action: PermissionAction,
  locale: AppLocale
): string {
  if (locale === 'en') {
    const map: Record<PermissionAction, string> = {
      view: 'View',
      create: 'Create',
      edit: 'Edit',
      delete: 'Delete',
      approve: 'Approve',
      export: 'Export',
      manage: 'Manage',
    };
    return map[action];
  }
  const map: Record<PermissionAction, string> = {
    view: 'عرض',
    create: 'إنشاء',
    edit: 'تعديل',
    delete: 'حذف',
    approve: 'اعتماد',
    export: 'تصدير',
    manage: 'إدارة',
  };
  return map[action];
}

export function translatePermissionModule(
  module: PermissionModule,
  locale: AppLocale
): string {
  if (locale === 'en') {
    const map: Record<PermissionModule, string> = {
      dashboard: 'Dashboard',
      reception: 'Reception',
      appointments: 'Appointments',
      patients: 'Patients',
      emr: 'EMR',
      doctorWorkspace: 'Doctor Workspace',
      sessions: 'Treatment Sessions',
      documentation: 'Clinical Documentation',
      cashier: 'Cashier',
      custody: 'Cash Custody',
      invoices: 'Invoices',
      financialReports: 'Financial Reports',
      staff: 'Staff Directory',
      rolesPermissions: 'Roles & Permissions',
      hr: 'Human Resources',
      technicalSupport: 'Technical Support',
      settings: 'Settings',
      auditLogs: 'Audit Logs',
      monitoring: 'Monitoring',
    };
    return map[module];
  }
  const map: Record<PermissionModule, string> = {
    dashboard: 'لوحة التحكم',
    reception: 'الاستقبال',
    appointments: 'المواعيد',
    patients: 'المرضى',
    emr: 'السجل الطبي',
    doctorWorkspace: 'مساحة الطبيب',
    sessions: 'جلسات العلاج',
    documentation: 'التوثيق السريري',
    cashier: 'الكاشير',
    custody: 'العهدة النقدية',
    invoices: 'الفواتير',
    financialReports: 'التقارير المالية',
    staff: 'الموظفون',
    rolesPermissions: 'الأدوار والصلاحيات',
    hr: 'الموارد البشرية',
    technicalSupport: 'الدعم التقني',
    settings: 'الإعدادات',
    auditLogs: 'سجل التدقيق',
    monitoring: 'المراقبة التقنية',
  };
  return map[module];
}

export function translateStaffManagementError(
  codeOrMessage: string,
  locale: AppLocale
): string {
  const enMap: Record<string, string> = {
    ERR_WEAK_PASSWORD: 'Password must be at least 8 non-space characters.',
    ERR_INVALID_CURRENT_PASSWORD: 'The current password is incorrect.',
    ERR_PASSWORD_CHANGE_REQUIRED: 'You must change your temporary password before continuing.',
    ERR_USERNAME_TAKEN: 'This username is already taken.',
    ERR_DUPLICATE_USERNAME: 'This username is already taken.',
    ERR_INVALID_USERNAME: 'Username must be 3–32 characters using letters, numbers, dots, underscores, or hyphens.',
    ERR_INVALID_DISPLAY_NAME: 'Enter a valid full name (at least 2 characters).',
    ERR_INVALID_TITLE: 'Enter a valid job title (at least 2 characters).',
    ERR_INVALID_ROLE: 'The selected role is not valid.',
    ERR_THERAPIST_REQUIRED: 'Select a therapist profile when creating a Therapist account.',
    ERR_THERAPIST_NOT_FOUND: 'The selected therapist profile does not exist.',
    ERR_FORBIDDEN_ROLE: 'You do not have permission to perform this staff management action.',
    ERR_FORBIDDEN_OWNER_ONLY: 'Only the Clinic Owner can perform this action.',
    ERR_SELF_ROLE_CHANGE: 'You cannot change your own role.',
    ERR_OWNER_PROTECTED: 'The Owner account is protected and cannot be modified here.',
    ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN: 'The Owner role cannot be assigned through this endpoint.',
    ERR_LAST_ACTIVE_OWNER: 'At least one active Owner account must remain enabled.',
    ERR_CANNOT_DEACTIVATE_SELF: 'You cannot deactivate your own account.',
    ERR_PERMISSION_DENIED: 'You do not have sufficient authority to grant those permissions.',
    ERR_USER_NOT_FOUND: 'Staff account not found.',
  };

  const arMap: Record<string, string> = {
    ERR_WEAK_PASSWORD: 'يجب أن تتكون كلمة المرور من ٨ أحرف غير فارغة على الأقل.',
    ERR_INVALID_CURRENT_PASSWORD: 'كلمة المرور الحالية غير صحيحة.',
    ERR_PASSWORD_CHANGE_REQUIRED: 'يجب تغيير كلمة المرور المؤقتة قبل المتابعة.',
    ERR_USERNAME_TAKEN: 'اسم المستخدم مستخدم بالفعل.',
    ERR_DUPLICATE_USERNAME: 'اسم المستخدم مستخدم بالفعل.',
    ERR_INVALID_USERNAME: 'يجب أن يكون اسم المستخدم بين 3 و 32 حرفاً (أحرف أو أرقام أو . _ -).',
    ERR_INVALID_DISPLAY_NAME: 'أدخل الاسم الكامل بشكل صحيح (حرفان على الأقل).',
    ERR_INVALID_TITLE: 'أدخل المسمى الوظيفي بشكل صحيح (حرفان على الأقل).',
    ERR_INVALID_ROLE: 'الدور الوظيفي المختار غير صالح.',
    ERR_THERAPIST_REQUIRED: 'يجب ربط حساب الأخصائي بملف أخصائي علاج طبيعي.',
    ERR_THERAPIST_NOT_FOUND: 'ملف الأخصائي المحدد غير موجود.',
    ERR_FORBIDDEN_ROLE: 'ليست لديك صلاحية تنفيذ هذا الإجراء على حسابات الموظفين.',
    ERR_FORBIDDEN_OWNER_ONLY: 'هذا الإجراء متاح لمالك العيادة فقط.',
    ERR_SELF_ROLE_CHANGE: 'لا يمكنك تغيير دورك الوظيفي بنفسك.',
    ERR_OWNER_PROTECTED: 'حساب المالك محمي ولا يمكن تعديله من هنا.',
    ERR_OWNER_ROLE_ASSIGNMENT_FORBIDDEN: 'لا يمكن تعيين دور المالك عبر هذه الواجهة.',
    ERR_LAST_ACTIVE_OWNER: 'يجب الإبقاء على حساب مالك نشط واحد على الأقل.',
    ERR_CANNOT_DEACTIVATE_SELF: 'لا يمكنك تعطيل حسابك الشخصي.',
    ERR_PERMISSION_DENIED: 'ليست لديك صلاحية كافية لمنح هذه الصلاحيات.',
    ERR_USER_NOT_FOUND: 'تعذر العثور على حساب الموظف.',
  };

  const mapped = locale === 'ar' ? arMap[codeOrMessage] : enMap[codeOrMessage];
  if (mapped) return mapped;
  if (codeOrMessage.startsWith('ERR_')) {
    return locale === 'ar'
      ? 'تعذر إتمام العملية. يرجى المحاولة مرة أخرى.'
      : 'The operation could not be completed. Please try again.';
  }
  return codeOrMessage;
}
