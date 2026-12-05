import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { AuthGuard } from '../auth/auth.guard';
import { HaveRequest } from '../tenancy/tenant.middleware';
import { AircraftDocumentInput } from './aircraft-document.util';
import { AircraftEquipmentInput } from './aircraft-equipment.util';
import { AircraftModelInput } from './aircraft-model.util';
import { AircraftUsageInput } from './aircraft-usage.util';
import { AircraftInput } from './aircraft.util';
import {
  CallNoteInput,
  MeetingInput,
  MinutesAckInput,
  MinutesRecordInput,
  ResponseInput,
} from './comms.util';
import { FlightPlanInput, WeightBalanceInput } from './flight-plan.util';
import { ExpenseInput, PartyInput, PaymentInput, ServiceInput, TaskInput } from './ops.util';
import { BookmarkInput, LibraryDocumentInput } from './library.util';
import {
  ComponentMoveInput,
  DiscrepancyEventInput,
  DiscrepancyInput,
  InspectionInput,
  LogReviewInput,
  MaterialRequestInput,
  ReleaseInput,
  WorkOrderInput,
  WorkOrderStepInput,
} from './maint.util';
import {
  SmsActionInput,
  SmsAssessmentInput,
  SmsChangeInput,
  SmsDocumentInput,
  SmsExtractInput,
  SmsIndicatorInput,
  SmsReportInput,
  SmsRiskInput,
  SmsStatusInput,
  SmsTrainingNeedInput,
} from './sms.util';
import { CrewInput, WorkspaceService } from './workspace.service';

@Controller()
@UseGuards(AuthGuard)
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('home')
  home(@Req() req: HaveRequest) {
    return this.workspace.home(req);
  }

  @Post('home/alerts/ack')
  acknowledgeHomeAlert(@Req() req: HaveRequest, @Body() body: { key?: string }) {
    return this.workspace.acknowledgeHomeAlert(req, body);
  }

  @Get('crew')
  crew(@Req() req: HaveRequest) {
    return this.workspace.crew(req);
  }

  @Get('crew/assignments')
  crewAssignments(@Req() req: HaveRequest) {
    return this.workspace.crewAssignments(req);
  }

  @Get('crew/assignable-flights')
  assignableFlights(@Req() req: HaveRequest) {
    return this.workspace.assignableFlights(req);
  }

  @Put('crew/assignments/:assignmentId')
  updateCrewAssignment(
    @Req() req: HaveRequest,
    @Param('assignmentId') assignmentId: string,
    @Body()
    body: {
      activity?: string;
      startsAt?: string;
      endsAt?: string;
      notes?: string;
      flightCode?: string;
      origin?: string;
      destination?: string;
      aircraftRegistration?: string;
      workerId?: string;
    },
  ) {
    return this.workspace.updateCrewAssignment(req, assignmentId, body);
  }

  @Delete('crew/assignments/:assignmentId')
  softDeleteCrewAssignment(@Req() req: HaveRequest, @Param('assignmentId') assignmentId: string) {
    return this.workspace.softDeleteCrewAssignment(req, assignmentId);
  }

  @Get('crew/document-order')
  documentOrder(@Req() req: HaveRequest) {
    return this.workspace.documentOrder(req);
  }

  @Put('crew/document-order')
  saveDocumentOrder(@Req() req: HaveRequest, @Body() body: { categories?: string[] }) {
    return this.workspace.saveDocumentOrder(req, body.categories ?? []);
  }

  @Post('crew/standby-rotation')
  createStandbyRotation(
    @Req() req: HaveRequest,
    @Body()
    body: {
      from?: string;
      to?: string;
      weekdays?: number[];
      place?: string;
      people?: string[];
      shifts?: { activity?: string; start?: string; end?: string }[];
      batchId?: string;
      preview?: boolean;
      acknowledgeConflicts?: boolean;
    },
  ) {
    return this.workspace.createStandbyRotation(req, body);
  }

  @Post('crew/flight-teams')
  createFlightTeam(
    @Req() req: HaveRequest,
    @Body()
    body: {
      flightCode?: string;
      startsAt?: string;
      endsAt?: string;
      route?: string;
      members?: { workerId?: string; role?: string }[];
      preview?: boolean;
      acknowledgeConflicts?: boolean;
    },
  ) {
    return this.workspace.createFlightTeam(req, body);
  }

  @Get('crew/:id')
  crewDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.crewDetail(req, id);
  }

  @Post('crew')
  createCrew(@Req() req: HaveRequest, @Body() body: CrewInput) {
    return this.workspace.createCrew(req, body);
  }

  @Put('crew/:id')
  updateCrew(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: CrewInput) {
    return this.workspace.updateCrew(req, id, body);
  }

  @Delete('crew/:id')
  softDeleteCrew(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.softDeleteCrew(req, id);
  }

  @Post('crew/documents/:documentId/review')
  reviewCrewDocument(
    @Req() req: HaveRequest,
    @Param('documentId') documentId: string,
    @Body() body: { decision?: string; note?: string },
  ) {
    return this.workspace.reviewCrewDocument(req, documentId, body);
  }

  @Post('crew/assignments/:assignmentId/publish')
  publishAssignment(@Req() req: HaveRequest, @Param('assignmentId') assignmentId: string) {
    return this.workspace.publishAssignment(req, assignmentId);
  }

  @Post('crew/assignments/:assignmentId/change-requests')
  requestAssignmentChange(
    @Req() req: HaveRequest,
    @Param('assignmentId') assignmentId: string,
    @Body() body: { reason?: string; activity?: string; startsAt?: string; endsAt?: string },
  ) {
    return this.workspace.requestAssignmentChange(req, assignmentId, body);
  }

  @Post('crew/change-requests/:requestId/review')
  reviewChangeRequest(
    @Req() req: HaveRequest,
    @Param('requestId') requestId: string,
    @Body() body: { decision?: string; note?: string },
  ) {
    return this.workspace.reviewChangeRequest(req, requestId, body);
  }

  @Post('crew/:id/previous-experience')
  addPreviousExperience(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body() body: { origin?: string; flightMinutes?: number; asOf?: string; functionCode?: string; registration?: string; note?: string },
  ) {
    return this.workspace.addPreviousExperience(req, id, body);
  }

  @Get('crew/:id/export/:kind')
  async exportCrew(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Param('kind') kind: string,
    @Res() reply: FastifyReply,
  ) {
    const bytes = await this.workspace.crewPdf(req, id, kind);
    reply.header('Content-Type', 'application/pdf');
    reply.header('Content-Disposition', `attachment; filename="crew-${kind}.pdf"`);
    return reply.send(bytes);
  }

  @Post('crew/:id/documents')
  createCrewDocument(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body()
    body: {
      category?: string;
      title?: string;
      documentNumber?: string;
      issuer?: string;
      expiresOn?: string;
      status?: string;
    },
  ) {
    return this.workspace.createCrewDocument(req, id, body);
  }

  @Put('crew/documents/:documentId')
  updateCrewDocument(
    @Req() req: HaveRequest,
    @Param('documentId') documentId: string,
    @Body()
    body: {
      category?: string;
      title?: string;
      documentNumber?: string;
      issuer?: string;
      expiresOn?: string;
      status?: string;
    },
  ) {
    return this.workspace.updateCrewDocument(req, documentId, body);
  }

  @Delete('crew/documents/:documentId')
  softDeleteCrewDocument(@Req() req: HaveRequest, @Param('documentId') documentId: string) {
    return this.workspace.softDeleteCrewDocument(req, documentId);
  }

  @Post('crew/:id/assignments')
  createCrewAssignment(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body()
    body: {
      activity?: string;
      startsAt?: string;
      endsAt?: string;
      notes?: string;
      flightCode?: string;
      origin?: string;
      destination?: string;
      aircraftRegistration?: string;
    },
  ) {
    return this.workspace.createCrewAssignment(req, id, body);
  }

  @Get('aircraft')
  aircraft(@Req() req: HaveRequest) {
    return this.workspace.aircraft(req);
  }

  @Get('aircraft/models')
  aircraftModels(@Req() req: HaveRequest) {
    return this.workspace.aircraftModels(req);
  }

  @Post('aircraft/models')
  createAircraftModel(@Req() req: HaveRequest, @Body() body: AircraftModelInput) {
    return this.workspace.createAircraftModel(req, body);
  }

  @Put('aircraft/models/:id')
  updateAircraftModel(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftModelInput) {
    return this.workspace.updateAircraftModel(req, id, body);
  }

  @Delete('aircraft/models/:id')
  softDeleteAircraftModel(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.softDeleteAircraftModel(req, id);
  }

  @Post('aircraft')
  createAircraft(@Req() req: HaveRequest, @Body() body: AircraftInput) {
    return this.workspace.createAircraft(req, body);
  }

  @Put('aircraft/:id')
  updateAircraft(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftInput) {
    return this.workspace.updateAircraft(req, id, body);
  }

  @Get('aircraft/:id')
  aircraftDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.aircraftDetail(req, id);
  }

  @Get('aircraft/:id/revisions')
  aircraftRevisions(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.aircraftRevisions(req, id);
  }

  @Post('aircraft/:id/documents')
  createAircraftDocument(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftDocumentInput) {
    return this.workspace.createAircraftDocument(req, id, body);
  }

  @Put('aircraft/documents/:documentId')
  updateAircraftDocument(
    @Req() req: HaveRequest,
    @Param('documentId') documentId: string,
    @Body() body: AircraftDocumentInput,
  ) {
    return this.workspace.updateAircraftDocument(req, documentId, body);
  }

  @Delete('aircraft/documents/:documentId')
  softDeleteAircraftDocument(@Req() req: HaveRequest, @Param('documentId') documentId: string) {
    return this.workspace.softDeleteAircraftDocument(req, documentId);
  }

  @Post('aircraft/:id/equipment')
  createAircraftEquipment(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftEquipmentInput) {
    return this.workspace.createAircraftEquipment(req, id, body);
  }

  @Put('aircraft/equipment/:id')
  updateAircraftEquipment(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftEquipmentInput) {
    return this.workspace.updateAircraftEquipment(req, id, body);
  }

  @Delete('aircraft/equipment/:id')
  softDeleteAircraftEquipment(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.softDeleteAircraftEquipment(req, id);
  }

  @Post('aircraft/:id/usage')
  createAircraftUsage(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftUsageInput) {
    return this.workspace.createAircraftUsage(req, id, body);
  }

  @Put('aircraft/usage/:id')
  updateAircraftUsage(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: AircraftUsageInput) {
    return this.workspace.updateAircraftUsage(req, id, body);
  }

  @Post('aircraft/:id/discrepancies')
  reportAircraftDiscrepancy(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: DiscrepancyInput) {
    return this.workspace.reportAircraftDiscrepancy(req, id, body);
  }

  @Get('flights')
  flights(@Req() req: HaveRequest) {
    return this.workspace.flights(req);
  }

  @Post('flights')
  createFlight(
    @Req() req: HaveRequest,
    @Body()
    body: {
      code?: string;
      aircraftId?: string;
      flightDate?: string;
      origin?: string;
      destination?: string;
      status?: string;
      eobt?: string;
    },
  ) {
    return this.workspace.createFlight(req, body);
  }

  @Get('flights/:id')
  flightDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.flightDetail(req, id);
  }

  @Put('flights/:id')
  updateFlight(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body()
    body: {
      code?: string;
      aircraftId?: string;
      flightDate?: string;
      origin?: string;
      destination?: string;
      status?: string;
      eobt?: string;
    },
  ) {
    return this.workspace.updateFlight(req, id, body);
  }

  @Put('flights/:id/plan')
  upsertFlightPlan(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: FlightPlanInput) {
    return this.workspace.upsertFlightPlan(req, id, body);
  }

  @Put('flights/:id/weight-balance')
  upsertWeightBalance(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: WeightBalanceInput) {
    return this.workspace.upsertWeightBalance(req, id, body);
  }

  @Post('flights/offline-events')
  createOfflineEvent(
    @Req() req: HaveRequest,
    @Body() body: { flightId?: string; occurredAt?: string; kind?: string; payload?: Record<string, unknown> },
  ) {
    return this.workspace.createOfflineEvent(req, body);
  }

  @Put('flights/:id/log')
  upsertFlightLog(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body()
    body: {
      blockMinutes?: number;
      flightMinutes?: number;
      cycles?: number;
      nightMinutes?: number;
      instrumentMinutes?: number;
      pilotName?: string;
      reviewStatus?: string;
      notes?: string;
      book?: string;
      reason?: string;
      crew?: { workerId?: string; functionCode?: string; countsAsFlight?: boolean }[];
    },
  ) {
    return this.workspace.upsertFlightLog(req, id, body);
  }

  @Post('flights/:id/legs')
  createFlightLeg(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body() body: { origin?: string; destination?: string; sequence?: number; eet?: string },
  ) {
    return this.workspace.createFlightLeg(req, id, body);
  }

  @Put('flights/legs/:legId')
  updateFlightLeg(
    @Req() req: HaveRequest,
    @Param('legId') legId: string,
    @Body() body: { origin?: string; destination?: string; sequence?: number; eet?: string },
  ) {
    return this.workspace.updateFlightLeg(req, legId, body);
  }

  @Delete('flights/legs/:legId')
  softDeleteFlightLeg(@Req() req: HaveRequest, @Param('legId') legId: string) {
    return this.workspace.softDeleteFlightLeg(req, legId);
  }

  @Get('operations/overview')
  operationsOverview(@Req() req: HaveRequest) {
    return this.workspace.operationsOverview(req);
  }

  @Get('operations/parties')
  parties(@Req() req: HaveRequest) {
    return this.workspace.parties(req);
  }

  @Post('operations/parties')
  createParty(@Req() req: HaveRequest, @Body() body: PartyInput) {
    return this.workspace.createParty(req, body);
  }

  @Put('operations/parties/:id')
  updateParty(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: PartyInput) {
    return this.workspace.updateParty(req, id, body);
  }

  @Get('operations/services')
  services(@Req() req: HaveRequest) {
    return this.workspace.services(req);
  }

  @Post('operations/services')
  createService(@Req() req: HaveRequest, @Body() body: ServiceInput) {
    return this.workspace.createService(req, body);
  }

  @Get('operations/services/:id')
  serviceDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.serviceDetail(req, id);
  }

  @Put('operations/services/:id')
  updateService(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ServiceInput) {
    return this.workspace.updateService(req, id, body);
  }

  @Post('operations/services/:id/transition')
  transitionService(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ServiceInput) {
    return this.workspace.transitionService(req, id, body);
  }

  @Get('operations/expenses')
  expenses(@Req() req: HaveRequest) {
    return this.workspace.expenses(req);
  }

  @Post('operations/expenses')
  createExpense(@Req() req: HaveRequest, @Body() body: ExpenseInput) {
    return this.workspace.createExpense(req, body);
  }

  @Get('operations/expenses/:id')
  expenseDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.expenseDetail(req, id);
  }

  @Put('operations/expenses/:id')
  updateExpense(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ExpenseInput) {
    return this.workspace.updateExpense(req, id, body);
  }

  @Put('operations/expenses/:id/status')
  updateExpenseStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ExpenseInput) {
    return this.workspace.updateExpenseStatus(req, id, body.status ?? '');
  }

  @Post('operations/expenses/:id/transition')
  transitionExpense(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ExpenseInput) {
    return this.workspace.transitionExpense(req, id, body);
  }

  @Post('operations/expenses/:id/revise')
  reviseExpense(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.reviseExpense(req, id);
  }

  @Get('operations/payments')
  payments(@Req() req: HaveRequest) {
    return this.workspace.payments(req);
  }

  @Post('operations/payments')
  createPayment(@Req() req: HaveRequest, @Body() body: PaymentInput) {
    return this.workspace.createPayment(req, body);
  }

  @Post('operations/payments/:id/transition')
  transitionPayment(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: PaymentInput) {
    return this.workspace.transitionPayment(req, id, body);
  }

  @Get('operations/tasks')
  tasks(@Req() req: HaveRequest) {
    return this.workspace.tasks(req);
  }

  @Post('operations/tasks')
  createTask(@Req() req: HaveRequest, @Body() body: TaskInput) {
    return this.workspace.createTask(req, body);
  }

  @Post('operations/tasks/:id/transition')
  transitionTask(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: TaskInput) {
    return this.workspace.transitionTask(req, id, body);
  }

  @Get('maintenance/overview')
  maintenanceOverview(@Req() req: HaveRequest) {
    return this.workspace.maintenanceOverview(req);
  }

  @Get('maintenance/inspections')
  inspections(@Req() req: HaveRequest) {
    return this.workspace.inspections(req);
  }

  @Get('maintenance/inspections/:id')
  inspectionDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.inspectionDetail(req, id);
  }

  @Post('maintenance/inspections')
  createInspection(@Req() req: HaveRequest, @Body() body: InspectionInput) {
    return this.workspace.createInspection(req, body);
  }

  @Put('maintenance/inspections/:id')
  updateInspection(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: InspectionInput) {
    return this.workspace.updateInspection(req, id, body);
  }

  @Post('maintenance/inspections/:id/transition')
  transitionInspection(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: InspectionInput) {
    return this.workspace.transitionInspection(req, id, body);
  }

  @Get('maintenance/discrepancies')
  discrepancies(@Req() req: HaveRequest) {
    return this.workspace.discrepancies(req);
  }

  @Get('maintenance/discrepancies/:id')
  discrepancyDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.discrepancyDetail(req, id);
  }

  @Post('maintenance/discrepancies')
  createDiscrepancy(@Req() req: HaveRequest, @Body() body: DiscrepancyInput) {
    return this.workspace.createDiscrepancy(req, body);
  }

  @Put('maintenance/discrepancies/:id')
  updateDiscrepancy(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: DiscrepancyInput) {
    return this.workspace.updateDiscrepancy(req, id, body);
  }

  @Post('maintenance/discrepancies/:id/transition')
  transitionDiscrepancy(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: DiscrepancyInput) {
    return this.workspace.transitionDiscrepancy(req, id, body);
  }

  @Post('maintenance/discrepancies/:id/events')
  addDiscrepancyEvent(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: DiscrepancyEventInput) {
    return this.workspace.addDiscrepancyEvent(req, id, body);
  }

  @Get('maintenance/work-orders')
  workOrders(@Req() req: HaveRequest) {
    return this.workspace.workOrders(req);
  }

  @Get('maintenance/work-orders/:id')
  workOrderDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.workOrderDetail(req, id);
  }

  @Post('maintenance/work-orders')
  createWorkOrder(@Req() req: HaveRequest, @Body() body: WorkOrderInput) {
    return this.workspace.createWorkOrder(req, body);
  }

  @Put('maintenance/work-orders/:id')
  updateWorkOrder(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: WorkOrderInput) {
    return this.workspace.updateWorkOrder(req, id, body);
  }

  @Post('maintenance/work-orders/:id/transition')
  transitionWorkOrder(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: WorkOrderInput) {
    return this.workspace.transitionWorkOrder(req, id, body);
  }

  @Post('maintenance/work-orders/:id/steps')
  addWorkOrderStep(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: WorkOrderStepInput) {
    return this.workspace.addWorkOrderStep(req, id, body);
  }

  @Post('maintenance/work-orders/:id/steps/:stepId/transition')
  transitionWorkOrderStep(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Param('stepId') stepId: string,
    @Body() body: WorkOrderStepInput,
  ) {
    return this.workspace.transitionWorkOrderStep(req, id, stepId, body);
  }

  @Get('maintenance/log-review')
  logReview(@Req() req: HaveRequest) {
    return this.workspace.logReview(req);
  }

  @Post('maintenance/log-review/:id/transition')
  transitionLogReview(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: LogReviewInput) {
    return this.workspace.transitionLogReview(req, id, body);
  }

  @Get('maintenance/components')
  components(@Req() req: HaveRequest) {
    return this.workspace.components(req);
  }

  @Post('maintenance/components/:id/move')
  moveComponent(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ComponentMoveInput) {
    return this.workspace.moveComponent(req, id, body);
  }

  @Get('maintenance/material-requests')
  materialRequests(@Req() req: HaveRequest) {
    return this.workspace.materialRequests(req);
  }

  @Post('maintenance/material-requests')
  createMaterialRequest(@Req() req: HaveRequest, @Body() body: MaterialRequestInput) {
    return this.workspace.createMaterialRequest(req, body);
  }

  @Post('maintenance/material-requests/:id/transition')
  transitionMaterialRequest(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: MaterialRequestInput) {
    return this.workspace.transitionMaterialRequest(req, id, body);
  }

  @Get('maintenance/releases')
  releases(@Req() req: HaveRequest) {
    return this.workspace.releases(req);
  }

  @Post('maintenance/releases')
  createRelease(@Req() req: HaveRequest, @Body() body: ReleaseInput) {
    return this.workspace.createRelease(req, body);
  }

  @Get('maintenance/history')
  maintenanceHistory(@Req() req: HaveRequest) {
    return this.workspace.maintenanceHistory(req);
  }

  @Get('sms/overview')
  smsOverview(@Req() req: HaveRequest) {
    return this.workspace.smsOverview(req);
  }

  @Get('sms/reports')
  smsReports(@Req() req: HaveRequest) {
    return this.workspace.smsReports(req);
  }

  @Get('sms/reports/:id')
  smsReportDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.smsReportDetail(req, id);
  }

  @Post('sms/reports')
  createSmsReport(@Req() req: HaveRequest, @Body() body: SmsReportInput) {
    return this.workspace.createSmsReport(req, body);
  }

  @Post('sms/reports/:id/transition')
  transitionSmsReport(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsStatusInput) {
    return this.workspace.transitionSmsReport(req, id, body);
  }

  @Put('sms/reports/:id/status')
  updateSmsStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsStatusInput) {
    return this.workspace.updateSmsStatus(req, id, body.status ?? '');
  }

  @Put('sms/reports/:id/extract')
  updateSmsExtract(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsExtractInput) {
    return this.workspace.updateSmsExtract(req, id, body);
  }

  @Get('sms/assessments')
  smsAssessments(@Req() req: HaveRequest) {
    return this.workspace.smsAssessments(req);
  }

  @Post('sms/assessments')
  createSmsAssessment(@Req() req: HaveRequest, @Body() body: SmsAssessmentInput) {
    return this.workspace.createSmsAssessment(req, body);
  }

  @Post('sms/assessments/:id/transition')
  transitionSmsAssessment(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsAssessmentInput) {
    return this.workspace.transitionSmsAssessment(req, id, body);
  }

  @Get('sms/risks')
  smsRisks(@Req() req: HaveRequest) {
    return this.workspace.smsRisks(req);
  }

  @Post('sms/risks')
  createSmsRisk(@Req() req: HaveRequest, @Body() body: SmsRiskInput) {
    return this.workspace.createSmsRisk(req, body);
  }

  @Post('sms/risks/:id/transition')
  transitionSmsRisk(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsRiskInput) {
    return this.workspace.transitionSmsRisk(req, id, body);
  }

  @Get('sms/actions')
  smsActions(@Req() req: HaveRequest) {
    return this.workspace.smsActions(req);
  }

  @Post('sms/actions')
  createSmsAction(@Req() req: HaveRequest, @Body() body: SmsActionInput) {
    return this.workspace.createSmsAction(req, body);
  }

  @Post('sms/actions/:id/transition')
  transitionSmsAction(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsActionInput) {
    return this.workspace.transitionSmsAction(req, id, body);
  }

  @Get('sms/documents')
  smsDocuments(@Req() req: HaveRequest) {
    return this.workspace.smsDocuments(req);
  }

  @Get('sms/documents/:id')
  smsDocumentDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.smsDocumentDetail(req, id);
  }

  @Post('sms/documents')
  createSmsDocument(@Req() req: HaveRequest, @Body() body: SmsDocumentInput) {
    return this.workspace.createSmsDocument(req, body);
  }

  @Post('sms/documents/:id/transition')
  transitionSmsDocument(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsDocumentInput) {
    return this.workspace.transitionSmsDocument(req, id, body);
  }

  @Post('sms/documents/:id/read')
  markSmsDocumentRead(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.markSmsDocumentRead(req, id);
  }

  @Get('sms/indicators')
  smsIndicators(@Req() req: HaveRequest) {
    return this.workspace.smsIndicators(req);
  }

  @Post('sms/indicators')
  createSmsIndicator(@Req() req: HaveRequest, @Body() body: SmsIndicatorInput) {
    return this.workspace.createSmsIndicator(req, body);
  }

  @Post('sms/indicators/:id/transition')
  transitionSmsIndicator(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsIndicatorInput) {
    return this.workspace.transitionSmsIndicator(req, id, body);
  }

  @Get('sms/changes')
  smsChanges(@Req() req: HaveRequest) {
    return this.workspace.smsChanges(req);
  }

  @Post('sms/changes')
  createSmsChange(@Req() req: HaveRequest, @Body() body: SmsChangeInput) {
    return this.workspace.createSmsChange(req, body);
  }

  @Post('sms/changes/:id/transition')
  transitionSmsChange(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsChangeInput) {
    return this.workspace.transitionSmsChange(req, id, body);
  }

  @Get('sms/training-needs')
  smsTrainingNeeds(@Req() req: HaveRequest) {
    return this.workspace.smsTrainingNeeds(req);
  }

  @Post('sms/training-needs')
  createSmsTrainingNeed(@Req() req: HaveRequest, @Body() body: SmsTrainingNeedInput) {
    return this.workspace.createSmsTrainingNeed(req, body);
  }

  @Post('sms/training-needs/:id/transition')
  transitionSmsTrainingNeed(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: SmsTrainingNeedInput) {
    return this.workspace.transitionSmsTrainingNeed(req, id, body);
  }

  @Get('communication/directory')
  communicationDirectory(@Req() req: HaveRequest) {
    return this.workspace.communicationDirectory(req);
  }

  @Get('communication/meetings')
  meetings(@Req() req: HaveRequest) {
    return this.workspace.meetings(req);
  }

  @Post('communication/meetings')
  createMeeting(@Req() req: HaveRequest, @Body() body: MeetingInput) {
    return this.workspace.createMeeting(req, body);
  }

  @Get('communication/meetings/:id')
  meetingDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.meetingDetail(req, id);
  }

  @Put('communication/meetings/:id')
  updateMeeting(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: MeetingInput) {
    return this.workspace.updateMeeting(req, id, body);
  }

  @Post('communication/meetings/:id/transition')
  transitionMeeting(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body() body: { status?: string; reason?: string },
  ) {
    return this.workspace.transitionMeeting(req, id, body);
  }

  @Post('communication/meetings/:id/response')
  respondToMeeting(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: ResponseInput) {
    return this.workspace.respondToMeeting(req, id, body);
  }

  @Get('communication/minutes')
  minutesList(@Req() req: HaveRequest) {
    return this.workspace.minutesList(req);
  }

  @Post('communication/minutes')
  createMinutes(@Req() req: HaveRequest, @Body() body: MinutesRecordInput) {
    return this.workspace.createMinutes(req, body);
  }

  @Get('communication/minutes/:id')
  minutesDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.minutesDetail(req, id);
  }

  @Put('communication/minutes/:id')
  updateMinutes(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: MinutesRecordInput) {
    return this.workspace.updateMinutes(req, id, body);
  }

  @Post('communication/minutes/:id/transition')
  transitionMinutes(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body() body: { status?: string; reason?: string },
  ) {
    return this.workspace.transitionMinutes(req, id, body);
  }

  @Post('communication/minutes/:id/acknowledgments')
  acknowledgeMinutes(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: MinutesAckInput) {
    return this.workspace.acknowledgeMinutes(req, id, body);
  }

  @Get('communication/call-notes')
  callNotes(@Req() req: HaveRequest) {
    return this.workspace.callNotes(req);
  }

  @Post('communication/call-notes')
  createCallNote(@Req() req: HaveRequest, @Body() body: CallNoteInput) {
    return this.workspace.createCallNote(req, body);
  }

  @Get('library/categories')
  libraryCategories(@Req() req: HaveRequest) {
    return this.workspace.libraryCategories(req);
  }

  @Get('library/documents')
  documents(@Req() req: HaveRequest) {
    return this.workspace.documents(req);
  }

  @Post('library/documents')
  createDocument(@Req() req: HaveRequest, @Body() body: LibraryDocumentInput) {
    return this.workspace.createDocument(req, body);
  }

  @Get('library/documents/:id')
  documentDetail(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.documentDetail(req, id);
  }

  @Put('library/documents/:id')
  updateDocument(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: LibraryDocumentInput) {
    return this.workspace.updateDocument(req, id, body);
  }

  @Post('library/documents/:id/transition')
  transitionDocument(
    @Req() req: HaveRequest,
    @Param('id') id: string,
    @Body() body: { status?: string; reason?: string },
  ) {
    return this.workspace.transitionDocument(req, id, body);
  }

  @Get('library/documents/:id/revisions')
  documentRevisions(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.documentRevisions(req, id);
  }

  @Get('library/bookmarks')
  bookmarks(@Req() req: HaveRequest) {
    return this.workspace.bookmarks(req);
  }

  @Post('library/bookmarks')
  createBookmark(@Req() req: HaveRequest, @Body() body: BookmarkInput) {
    return this.workspace.createBookmark(req, body);
  }

  @Put('library/bookmarks/:id')
  updateBookmark(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: BookmarkInput) {
    return this.workspace.updateBookmark(req, id, body);
  }

  @Delete('library/bookmarks/:id')
  deleteBookmark(@Req() req: HaveRequest, @Param('id') id: string) {
    return this.workspace.deleteBookmark(req, id);
  }

  @Get('library/acknowledgments')
  acknowledgments(@Req() req: HaveRequest) {
    return this.workspace.acknowledgments(req);
  }

  @Post('library/acknowledgments')
  createAcknowledgment(
    @Req() req: HaveRequest,
    @Body() body: { documentId?: string; notes?: string },
  ) {
    return this.workspace.createAcknowledgment(req, body);
  }

  @Get('training/overview')
  trainingOverview(@Req() req: HaveRequest) {
    return this.workspace.trainingOverview(req);
  }

  @Get('training/programs')
  trainingPrograms(@Req() req: HaveRequest) {
    return this.workspace.trainingPrograms(req);
  }

  @Post('training/programs')
  createTrainingProgram(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingProgram(req, body);
  }

  @Put('training/programs/:id')
  updateTrainingProgram(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.workspace.updateTrainingProgram(req, id, body);
  }

  @Put('training/programs/:id/status')
  trainingProgramStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'programs', 'program', id, body.status ?? '');
  }

  @Get('training/courses')
  trainingCourses(@Req() req: HaveRequest) {
    return this.workspace.trainingCourses(req);
  }

  @Post('training/courses')
  createTrainingCourse(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingCourse(req, body);
  }

  @Put('training/courses/:id')
  updateTrainingCourse(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.workspace.updateTrainingCourse(req, id, body);
  }

  @Put('training/courses/:id/status')
  trainingCourseStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'courses', 'course', id, body.status ?? '');
  }

  @Get('training/participants')
  trainingParticipants(@Req() req: HaveRequest) {
    return this.workspace.trainingParticipants(req);
  }

  @Post('training/participants')
  createTrainingParticipant(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingParticipant(req, body);
  }

  @Put('training/participants/:id/status')
  trainingParticipantStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'participants', 'participant', id, body.status ?? '');
  }

  @Get('training/enrollments')
  trainingEnrollments(@Req() req: HaveRequest) {
    return this.workspace.trainingEnrollments(req);
  }

  @Post('training/enrollments')
  createTrainingEnrollment(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingEnrollment(req, body);
  }

  @Put('training/enrollments/:id/status')
  trainingEnrollmentStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'enrollments', 'enrollment', id, body.status ?? '');
  }

  @Get('training/sessions')
  trainingSessions(@Req() req: HaveRequest) {
    return this.workspace.trainingSessions(req);
  }

  @Post('training/sessions')
  createTrainingSession(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingSession(req, body);
  }

  @Put('training/sessions/:id')
  updateTrainingSession(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.workspace.updateTrainingSession(req, id, body);
  }

  @Put('training/sessions/:id/status')
  trainingSessionStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'sessions', 'session', id, body.status ?? '');
  }

  @Get('training/templates')
  trainingTemplates(@Req() req: HaveRequest) {
    return this.workspace.trainingTemplates(req);
  }

  @Post('training/templates')
  createTrainingTemplate(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingTemplate(req, body);
  }

  @Put('training/templates/:id')
  updateTrainingTemplate(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.workspace.updateTrainingTemplate(req, id, body);
  }

  @Put('training/templates/:id/status')
  trainingTemplateStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'templates', 'template', id, body.status ?? '');
  }

  @Get('training/assessments')
  trainingAssessments(@Req() req: HaveRequest) {
    return this.workspace.trainingAssessments(req);
  }

  @Post('training/assessments')
  createTrainingAssessment(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingAssessment(req, body);
  }

  @Get('training/documents')
  trainingDocuments(@Req() req: HaveRequest) {
    return this.workspace.trainingDocuments(req);
  }

  @Post('training/documents')
  createTrainingDocument(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingDocument(req, body);
  }

  @Put('training/documents/:id/status')
  trainingDocumentStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'documents', 'document', id, body.status ?? '');
  }

  @Put('training/assessments/:id/score')
  scoreTrainingAssessment(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.workspace.scoreTrainingAssessment(req, id, body);
  }

  @Put('training/assessments/:id/status')
  trainingAssessmentStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'assessments', 'assessment', id, body.status ?? '');
  }

  @Get('training/attendance')
  trainingAttendance(@Req() req: HaveRequest) {
    return this.workspace.trainingAttendance(req);
  }

  @Post('training/attendance')
  upsertTrainingAttendance(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.upsertTrainingAttendance(req, body);
  }

  @Get('training/merit')
  trainingMerit(@Req() req: HaveRequest) {
    return this.workspace.trainingMerit(req);
  }

  @Get('training/certificates')
  trainingCertificates(@Req() req: HaveRequest) {
    return this.workspace.trainingCertificates(req);
  }

  @Post('training/certificates')
  createTrainingCertificate(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingCertificate(req, body);
  }

  @Put('training/certificates/:id/status')
  trainingCertificateStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'certificates', 'certificate', id, body.status ?? '');
  }

  @Get('training/materials')
  trainingMaterials(@Req() req: HaveRequest) {
    return this.workspace.trainingMaterials(req);
  }

  @Post('training/materials')
  createTrainingMaterial(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingMaterial(req, body);
  }

  @Put('training/materials/:id/status')
  trainingMaterialStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'materials', 'material', id, body.status ?? '');
  }

  @Get('training/credits')
  trainingCredits(@Req() req: HaveRequest) {
    return this.workspace.trainingCredits(req);
  }

  @Get('training/quality')
  trainingQuality(@Req() req: HaveRequest) {
    return this.workspace.trainingQuality(req);
  }

  @Post('training/quality')
  createTrainingQuality(@Req() req: HaveRequest, @Body() body: Record<string, unknown>) {
    return this.workspace.createTrainingQuality(req, body);
  }

  @Put('training/quality/:id/status')
  trainingQualityStatus(@Req() req: HaveRequest, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.workspace.changeTrainingStatus(req, 'quality', 'quality', id, body.status ?? '');
  }

  @Get('settings/company')
  companySettings(@Req() req: HaveRequest) {
    return this.workspace.companySettings(req);
  }

  @Patch('settings/company')
  updateCompanySettings(
    @Req() req: HaveRequest,
    @Body()
    body: {
      displayName?: string;
      tagline?: string;
      primaryColor?: string;
      accentColor?: string;
      legalName?: string;
      taxId?: string;
      address?: string;
      contactEmail?: string;
      contactPhone?: string;
    },
  ) {
    return this.workspace.updateCompanySettings(req, body);
  }

  @Get('settings/profiles')
  profiles(@Req() req: HaveRequest) {
    return this.workspace.profiles(req);
  }

  @Get('settings/users')
  users(@Req() req: HaveRequest) {
    return this.workspace.users(req);
  }

  @Post('settings/users')
  createUser(
    @Req() req: HaveRequest,
    @Body() body: { name?: string; email?: string; password?: string; profile?: string; profiles?: string[]; listings?: string[] },
  ) {
    return this.workspace.createUser(req, body);
  }

  @Patch('settings/users/:email')
  updateUser(
    @Req() req: HaveRequest,
    @Param('email') email: string,
    @Body() body: { name?: string; profile?: string; profiles?: string[]; active?: boolean; password?: string; listings?: string[] },
  ) {
    return this.workspace.updateUser(req, decodeURIComponent(email), body);
  }

  @Get('settings/preferences')
  presentation(@Req() req: HaveRequest) {
    return this.workspace.presentation(req);
  }

  @Patch('settings/preferences')
  updatePresentation(
    @Req() req: HaveRequest,
    @Body() body: { zone?: string; dateFormat?: string; clock?: string },
  ) {
    return this.workspace.updatePresentation(req, body);
  }

  @Get('settings/audit')
  settingsAudit(@Req() req: HaveRequest) {
    return this.workspace.settingsAudit(req);
  }

  @Patch('settings/users/:email/active')
  updateUserActive(
    @Req() req: HaveRequest,
    @Param('email') email: string,
    @Body() body: { active?: boolean },
  ) {
    return this.workspace.updateUserActive(req, decodeURIComponent(email), body.active === true);
  }

  @Patch('settings/users/:email/profile')
  updateUserProfile(
    @Req() req: HaveRequest,
    @Param('email') email: string,
    @Body() body: { profile?: string },
  ) {
    return this.workspace.updateUserProfile(req, decodeURIComponent(email), body.profile ?? '');
  }

  @Patch('settings/language')
  setLanguage(@Req() req: HaveRequest, @Body() body: { language?: string }) {
    return this.workspace.setPreferredLanguage(req, body.language ?? '');
  }
}
