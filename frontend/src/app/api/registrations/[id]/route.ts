import { NextRequest, NextResponse } from 'next/server';
import { cancelRegistration, updateRegistrationAttendance } from '@/lib/db';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: idStr } = await params;
    const regId = parseInt(idStr, 10);
    if (!Number.isFinite(regId)) {
      return NextResponse.json(
        { error: 'รหัสรายการลงทะเบียนไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { teacherPin, attended } = body;

    if (typeof attended !== 'boolean') {
      return NextResponse.json(
        { error: 'กรุณาระบุสถานะการเช็กชื่อให้ถูกต้อง' },
        { status: 400 }
      );
    }

    const updated = await updateRegistrationAttendance(regId, attended, teacherPin);

    return NextResponse.json({
      message: updated.attended ? 'เช็กชื่อช่วยงานเรียบร้อยแล้ว' : 'ยกเลิกการเช็กชื่อแล้ว',
      id: updated.id,
      attended: Boolean(updated.attended),
      registration: updated,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'ไม่สามารถอัปเดตสถานะการเช็กชื่อได้';
    const status = message.includes('รหัส PIN') ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: idStr } = await params;
    const regId = parseInt(idStr, 10);

    const body = await request.json().catch(() => ({}));
    const { studentId, teacherPin } = body;

    await cancelRegistration(regId, { studentId, teacherPin });

    return NextResponse.json({
      message: 'ถอนชื่อจากการลงทะเบียนเรียบร้อยแล้ว',
      id: regId,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'ไม่สามารถยกเลิกการลงทะเบียนได้' },
      { status: 400 }
    );
  }
}
