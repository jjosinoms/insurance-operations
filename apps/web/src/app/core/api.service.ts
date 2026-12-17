import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import type {
  Client,
  Dashboard,
  Page,
  Policy,
  PremiumPreview,
  Quote,
  RenewalAlert,
  ReportRun,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly base = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  dashboard(): Observable<Dashboard> {
    return this.http.get<Dashboard>(`${this.base}/dashboard`);
  }

  clients(page = 1, search = ''): Observable<Page<Client>> {
    const params = new HttpParams().set('page', page).set('pageSize', 20).set('search', search);
    return this.http.get<Page<Client>>(`${this.base}/clients`, { params });
  }

  createClient(payload: Partial<Client>): Observable<Client> {
    return this.http.post<Client>(`${this.base}/clients`, payload);
  }

  quotes(status = ''): Observable<Page<Quote>> {
    let params = new HttpParams().set('pageSize', 50);
    if (status) params = params.set('status', status);
    return this.http.get<Page<Quote>>(`${this.base}/quotes`, { params });
  }

  previewPremium(payload: {
    productType: string;
    coverageAmount: number;
    riskScore: number;
    installments: number;
  }): Observable<PremiumPreview> {
    return this.http.post<PremiumPreview>(`${this.base}/quotes/preview`, payload);
  }

  createQuote(payload: Record<string, unknown>): Observable<Quote> {
    return this.http.post<Quote>(`${this.base}/quotes`, payload);
  }

  updateQuoteStatus(id: string, status: string, version: number): Observable<Quote> {
    return this.http.patch<Quote>(`${this.base}/quotes/${id}/status`, { status, version });
  }

  convertQuote(id: string, payload: Record<string, unknown>): Observable<Policy> {
    return this.http.post<Policy>(`${this.base}/quotes/${id}/convert`, payload);
  }

  policies(status = '', search = ''): Observable<Page<Policy>> {
    let params = new HttpParams().set('pageSize', 50).set('search', search);
    if (status) params = params.set('status', status);
    return this.http.get<Page<Policy>>(`${this.base}/policies`, { params });
  }

  renewPolicy(id: string, payload: Record<string, unknown>): Observable<Policy> {
    return this.http.post<Policy>(`${this.base}/policies/${id}/renew`, payload);
  }

  alerts(status = ''): Observable<Page<RenewalAlert>> {
    let params = new HttpParams().set('pageSize', 50);
    if (status) params = params.set('status', status);
    return this.http.get<Page<RenewalAlert>>(`${this.base}/alerts`, { params });
  }

  markAlertDone(id: string): Observable<RenewalAlert> {
    return this.http.patch<RenewalAlert>(`${this.base}/alerts/${id}/done`, {});
  }

  scanRenewals(): Observable<{ queued: boolean }> {
    return this.http.post<{ queued: boolean }>(`${this.base}/alerts/scan`, {});
  }

  reports(): Observable<Page<ReportRun>> {
    return this.http.get<Page<ReportRun>>(`${this.base}/reports`, {
      params: new HttpParams().set('pageSize', 20),
    });
  }

  createReport(type: string, days: number): Observable<ReportRun> {
    // Chave de idempotência gerada no cliente: clique duplo não duplica.
    const idempotencyKey = `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return this.http.post<ReportRun>(`${this.base}/reports`, { type, days, idempotencyKey });
  }
}


export { apiErrorMessage } from './errors';
