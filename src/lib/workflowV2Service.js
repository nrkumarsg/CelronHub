import { supabase } from './supabase';

const padZero = (num, length) => String(num).padStart(length, '0');

/**
 * Fetch revision history for a document.
 * Filters by original_document_id or document_no pattern.
 */
export const getDocumentHistory = async (doc) => {
    const originalId = doc.original_document_id || doc.id;
    const { data, error } = await supabase
        .from('workflow_documents')
        .select('*')
        .or(`id.eq.${originalId},original_document_id.eq.${originalId}`)
        .order('revision_no', { ascending: false });

    return { data, error };
};

/**
 * Generate Next Document Number
 * Pattern: [PREFIX]-YYYYMM-XXXX
 */
const getCompanyPrefixAndJobPrefix = async (companyId) => {
    let docPrefix = '';
    let jobPrefix = 'CEL';
    if (!companyId) return { docPrefix, jobPrefix };

    try {
        const { data: company } = await supabase
            .from('companies')
            .select('name')
            .eq('id', companyId)
            .single();

        if (company?.name) {
            const name = company.name.toUpperCase();
            if (name.includes('ARKIS')) {
                docPrefix = 'ARKIS-';
                jobPrefix = 'ARKIS';
            } else if (name.includes('ARK INTERNATIONAL')) {
                docPrefix = 'AIS-';
                jobPrefix = 'AIS';
            } else if (name.includes('CEL-RON') || name.includes('CELRON')) {
                docPrefix = '';
                jobPrefix = 'CEL';
            } else {
                // Auto prefix/initials generator for new companies (e.g. Seaway Control Services -> SCS)
                const stopWords = ['PTE', 'LTD', 'LIMITED', 'CO', 'CORP', 'CORPORATION', 'AND', 'THE', 'OF', 'PTE.', 'LTD.'];
                const words = company.name
                    .replace(/[^a-zA-Z0-9\s]/g, '') // Remove punctuation
                    .split(/\s+/)
                    .filter(w => w && !stopWords.includes(w.toUpperCase()));
                
                let initials = '';
                if (words.length >= 2) {
                    initials = words.map(w => w[0].toUpperCase()).join('');
                } else if (words.length === 1) {
                    initials = words[0].substring(0, 3).toUpperCase();
                } else {
                    initials = 'DOC';
                }
                
                docPrefix = `${initials}-`;
                jobPrefix = initials;
            }
        }
    } catch (e) {
        console.error('Error fetching company name:', e);
    }
    return { docPrefix, jobPrefix };
};

export const getLetterSuffix = (index) => {
    let suffix = '';
    let i = index;
    while (i >= 0) {
        suffix = String.fromCharCode(65 + (i % 26)) + suffix;
        i = Math.floor(i / 26) - 1;
    }
    return suffix;
};

export const generateDocNumber = async (companyId, type, isRevision = false, originalNo = null, assignedJobNo = null) => {
    if (isRevision && originalNo) {
        // Pattern: [ORIGINAL]-R[REV_NO]
        const { data: latestRev } = await supabase
            .from('workflow_documents')
            .select('document_no')
            .ilike('document_no', `${originalNo}-R%`)
            .order('document_no', { ascending: false })
            .limit(1);

        if (latestRev && latestRev.length > 0) {
            const lastNo = latestRev[0].document_no;
            const rPart = lastNo.split('-R')[1];
            const nextRev = (parseInt(rPart, 10) || 0) + 1;
            return `${originalNo}-R${nextRev}`;
        }
        return `${originalNo}-R1`;
    }

    const today = new Date();
    const yy = String(today.getFullYear()).slice(2);
    const mm = padZero(today.getMonth() + 1, 2);

    const { docPrefix, jobPrefix } = await getCompanyPrefixAndJobPrefix(companyId);

    let prefix = 'DOC';
    switch (type) {
        case 'Enquiry': prefix = 'ENQ'; break;
        case 'Quotation': prefix = 'QTN'; break;
        case 'Purchase Order': prefix = 'PO'; break;
        case 'Delivery Order': prefix = 'DO'; break;
        case 'Service Report': prefix = 'SR'; break;
        case 'Certificate': prefix = 'CERT'; break;
        case 'Proforma Invoice': prefix = 'PRO'; break;
        case 'Packing List': prefix = 'PKL'; break;
        case 'Tax Invoice': prefix = 'INV'; break;
        case 'Payment Received': prefix = 'PAY'; break;
        case 'Statement of Account': prefix = 'SOA'; break;
        case 'Job': prefix = 'CEL'; break; // v3 Requirement
        case 'Order Acknowledgment': prefix = 'ORA'; break;
        case 'Credit Note': prefix = 'CN'; break;
    }

    // Handle Job-assigned documents with dynamic letter suffixing (A, B, C ... Z, AA...)
    if (assignedJobNo && type !== 'Job') {
        const jobParts = assignedJobNo.split('-');
        const jobNumPart = jobParts.length > 1 ? jobParts.slice(1).join('-') : assignedJobNo;
        const baseDocNo = `${prefix}-${jobNumPart}`;

        let existingCount = 0;
        try {
            const { data: existingDocs } = await supabase
                .from('workflow_documents')
                .select('id, document_no')
                .eq('company_id', companyId)
                .eq('document_type', type)
                .eq('assigned_job_no', assignedJobNo)
                .not('document_no', 'ilike', '%-R%');

            if (existingDocs) {
                existingCount = existingDocs.length;
            }
        } catch (e) {
            console.warn('Error fetching existing job suite docs for suffix:', e);
        }

        // Check if baseDocNo itself is free (e.g. CN-2609-6117)
        const { data: baseCheck } = await supabase
            .from('workflow_documents')
            .select('id')
            .eq('document_no', baseDocNo)
            .maybeSingle();

        if (!baseCheck) {
            return baseDocNo;
        }

        // If baseDocNo already exists, assign dynamic letter suffix (A, B, C...)
        let letterIdx = existingCount > 0 ? existingCount - 1 : 0;
        let candidateNo = `${baseDocNo}${getLetterSuffix(letterIdx)}`;
        let isUnique = false;
        let attempts = 0;

        while (!isUnique && attempts < 100) {
            const { data: check } = await supabase
                .from('workflow_documents')
                .select('id')
                .eq('document_no', candidateNo)
                .maybeSingle();

            if (!check) {
                isUnique = true;
            } else {
                letterIdx++;
                candidateNo = `${baseDocNo}${getLetterSuffix(letterIdx)}`;
                attempts++;
            }
        }

        return candidateNo;
    }

    let finalPrefix = prefix;
    if (type === 'Job') {
        finalPrefix = jobPrefix;
    } else if (docPrefix) {
        finalPrefix = `${docPrefix}${prefix}`;
    }

    const fullPrefix = `${finalPrefix}-${yy}${mm}-`;

    // Fetch the latest numbers across all months to find the absolute maximum serial number
    let query = supabase
        .from('workflow_documents')
        .select('document_no')
        .eq('company_id', companyId)
        .ilike('document_no', `${finalPrefix}-%`)
        .not('document_no', 'ilike', '%-R%') // Exclude revisions
        .order('created_at', { ascending: false });

    if (type !== 'Job') {
        query = query.eq('document_type', type)
                     .or('is_job.eq.false,is_job.is.null'); // Only look at standalone document sequences
    }

    const { data, error } = await query;

    let nextNum = 1;
    if (type === 'Job' && jobPrefix === 'CEL') nextNum = 6051;

    if (data && data.length > 0) {
        let maxNum = 0;
        for (const doc of data) {
            const parts = doc.document_no.split('-');
            const lastPart = parts[parts.length - 1];
            const num = parseInt(lastPart, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        }
        if (maxNum > 0) {
            nextNum = Math.max(nextNum, maxNum + 1);
        }
    }

    // Safety Loop: Ensure the generated number is truly unique
    let finalNo = `${fullPrefix}${padZero(nextNum, 4)}`;
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 100) {
        const { data: existing } = await supabase
            .from('workflow_documents')
            .select('id')
            .eq('document_no', finalNo)
            .maybeSingle();
        
        if (!existing) {
            isUnique = true;
        } else {
            nextNum++;
            finalNo = `${fullPrefix}${padZero(nextNum, 4)}`;
            attempts++;
        }
    }

    return finalNo;
};

/**
 * Fetch Documents by Type
 */
export const getWorkflowDocuments = async (companyId, type = null, onlyJobs = false, summaryOnly = false) => {
    const selectFields = summaryOnly
        ? `
            id, document_no, assigned_job_no, document_type, status, total_amount, currency,
            issue_date, created_at, expiry_date, subject, customer_po_no, customer_ref,
            drive_folder_id, delivery_verification, partner_id, contact_id, is_job, revision_no,
            partners!partner_id(id, name),
            contacts!contact_id(id, name),
            vessels!vessel_id(id, vessel_name),
            work_locations!work_location_id(id, location_name)
        `
        : `
            *,
            partners!partner_id(*),
            vessels!vessel_id(id, vessel_name),
            work_locations!work_location_id(id, location_name),
            contacts!contact_id(id, name, email, handphone)
        `;

    let query = supabase
        .from('workflow_documents')
        .select(selectFields)
        .order('created_at', { ascending: false });

    if (companyId) {
        query = query.or(`company_id.eq.${companyId},company_id.is.null`);
    }

    if (onlyJobs) {
        query = query.not('assigned_job_no', 'is', null);
    }

    if (type) {
        if (Array.isArray(type)) {
            query = query.in('document_type', type);
        } else {
            query = query.eq('document_type', type);
        }
    }

    const { data, error } = await query;
    return { data, error };
};


/**
 * Fetch Statement of Account Data
 */
export const getStatementData = async (companyId, partnerId, startDate, endDate) => {
    // Fetch all Invoices, Proformas, and Payments for this partner up to endDate
    // We need earlier ones to calculate opening balance correctly
    const isGlobalSummary = !partnerId;
    const selectFields = isGlobalSummary
        ? 'id, document_no, document_type, assigned_job_no, enquiry_id, partner_id, currency, total_amount, issue_date, status, partners!partner_id(id, name)'
        : 'id, document_no, document_type, assigned_job_no, enquiry_id, partner_id, currency, total_amount, issue_date, status, internal_notes, original_document_id, customer_ref, customer_po_no, subject, partners!partner_id(id, name), vessels!vessel_id(vessel_name), work_locations!work_location_id(location_name)';

    const pageSize = 1000;
    let page = 0;
    let allData = [];
    let keepFetching = true;

    while (keepFetching) {
        let query = supabase
            .from('workflow_documents')
            .select(selectFields)
            .range(page * pageSize, (page + 1) * pageSize - 1);

        if (companyId) {
            query = query.or(`company_id.eq.${companyId},company_id.is.null`);
        }

        query = query
            .in('document_type', ['Tax Invoice', 'Proforma Invoice', 'Invoice', 'Payment Received', 'Credit Note'])
            .neq('status', 'Cancelled')
            .order('issue_date', { ascending: true });

        if (endDate) {
            query = query.lte('issue_date', endDate);
        }

        if (partnerId) {
            query = query.eq('partner_id', partnerId);
        }

        const { data: chunk, error } = await query;

        if (error) {
            console.error('getStatementData query error:', error);
            return { data: null, error };
        }

        if (chunk && chunk.length > 0) {
            allData = [...allData, ...chunk];
            if (chunk.length < pageSize) {
                keepFetching = false;
            } else {
                page++;
            }
        } else {
            keepFetching = false;
        }
    }

    const data = allData;

    let partner = null;
    if (partnerId) {
        const { data: pData } = await supabase
            .from('partners')
            .select('*')
            .eq('id', partnerId)
            .single();
        partner = pData;
    }

    return { data, partner, error: null };
};

/**
 * Get Detailed Hub Stats
 */
export const getHubStats = async (companyId) => {
    try {
        const [v1Enquiries, v2Docs, quotes] = await Promise.all([
            supabase.from('customer_enquiries').select('id, status').eq('company_id', companyId),
            supabase.from('workflow_documents').select('id, document_type, total_amount, status').eq('company_id', companyId),
            supabase.from('supplier_quotes').select('id').eq('company_id', companyId)
        ]);

        const stats = {
            activeEnquiries: v1Enquiries.data?.filter(e => !['Job Created', 'Cancelled'].includes(e.status)).length || 0,
            pendingRFQs: v2Docs.data?.filter(d => d.document_type === 'Enquiry' && d.status === 'Draft').length || 0,
            receivedQuotes: quotes.data?.length || 0,
            totalPOValue: v2Docs.data?.filter(d => d.document_type === 'Purchase Order').reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0) || 0
        };

        return stats;
    } catch (err) {
        console.error("Error fetching hub stats:", err);
        return { activeEnquiries: 0, pendingRFQs: 0, receivedQuotes: 0, totalPOValue: 0 };
    }
};

/**
 * Get RFQ and Quote counts for a specific enquiry
 */
export const getEnquiryLinkedStats = async (enquiryId) => {
    try {
        const [rfqs, quotes] = await Promise.all([
            supabase.from('workflow_documents').select('id').eq('enquiry_id', enquiryId).eq('document_type', 'Enquiry'),
            supabase.from('supplier_quotes').select('id').eq('enquiry_id', enquiryId)
        ]);
        return {
            rfqCount: rfqs.data?.length || 0,
            quoteCount: quotes.data?.length || 0
        };
    } catch (err) {
        return { rfqCount: 0, quoteCount: 0 };
    }
};

/**
 * Track that an enquiry has been floated to specific suppliers
 */
export const trackFloatedRFQ = async (enquiryId, supplierIds, companyId) => {
    // Update enquiry status to reflect it has been floated
    const { error } = await supabase
        .from('customer_enquiries')
        .update({ 
            status: 'RFQ Floated',
            updated_at: new Date().toISOString()
        })
        .eq('id', enquiryId);
    
    if (error) console.error("Error updating enquiry status:", error);
    
    return { success: !error };
};

/**
 * Fetch Documents linked to a Job
 */
export const getWorkflowDocumentsByJob = async (jobId) => {
    const { data, error } = await supabase
        .from('workflow_documents')
        .select(`*, partners(name), vessels!vessel_id(vessel_name), work_locations!work_location_id(location_name)`)
        .or(`job_id.eq.${jobId},id.eq.${jobId}`)
        .order('created_at', { ascending: false });
    return { data, error };
};

/**
 * Fetch Documents linked to an Enquiry
 */
export const getWorkflowDocumentsByEnquiry = async (enquiryId) => {
    const { data, error } = await supabase
        .from('workflow_documents')
        .select(`*, partners(name), vessels!vessel_id(vessel_name), work_locations!work_location_id(location_name)`)
        .eq('enquiry_id', enquiryId)
        .order('created_at', { ascending: false });
    return { data, error };
};

/**
 * Fetch Single Document with All Line Items
 */
export const getWorkflowDocumentById = async (id) => {
    if (!id) return { data: null, error: new Error('Document ID is required') };

    // 1. Try fetching by primary key ID
    let { data: document, error: docError } = await supabase
        .from('workflow_documents')
        .select(`*, partners(*), vessels(*), contacts!contact_id(*), work_locations(*)`)
        .eq('id', id)
        .maybeSingle();

    // 2. If not found by primary key ID, search by document_no or assigned_job_no
    if (!document) {
        const { data: docByNo } = await supabase
            .from('workflow_documents')
            .select(`*, partners(*), vessels(*), contacts!contact_id(*), work_locations(*)`)
            .or(`document_no.eq.${id},assigned_job_no.eq.${id}`)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (docByNo) {
            document = docByNo;
            docError = null;
        }
    }

    // 3. If still not found, check if it's a V1 Customer Enquiry ID
    if (!document) {
        const { data: enq } = await supabase
            .from('customer_enquiries')
            .select(`*, partners:customer_id(*), vessels(*), contacts:contact_id(*), work_locations(*)`)
            .eq('id', id)
            .maybeSingle();

        if (enq) {
            // Check if a V2 document converted from this enquiry exists
            const { data: v2FromEnq } = await supabase
                .from('workflow_documents')
                .select(`*, partners(*), vessels(*), contacts!contact_id(*), work_locations(*)`)
                .eq('enquiry_id', id)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (v2FromEnq) {
                document = v2FromEnq;
                docError = null;
            } else {
                document = {
                    id: enq.id,
                    company_id: enq.company_id,
                    document_type: 'Quotation',
                    document_no: enq.enquiry_no || 'Draft',
                    partner_id: enq.customer_id,
                    contact_id: enq.contact_id,
                    vessel_id: enq.vessel_id,
                    work_location_id: enq.work_location_id,
                    subject: enq.subject || `Ref: ${enq.enquiry_no}`,
                    customer_ref: enq.customer_ref,
                    status: enq.status || 'Draft',
                    currency: 'SGD',
                    enquiry_id: enq.id,
                    partners: enq.partners,
                    vessels: enq.vessels,
                    contacts: enq.contacts,
                    work_locations: enq.work_locations
                };
                docError = null;
            }
        }
    }

    if (!document) {
        return { data: null, error: docError || new Error(`Document with ID/No "${id}" not found or has been removed.`) };
    }

    const { data: items, error: itemsError } = await supabase
        .from('workflow_line_items')
        .select('*')
        .eq('document_id', document.id)
        .order('sort_order', { ascending: true });

    // Deduplicate items to fix legacy database repeats
    const rawItems = items || [];
    const uniqueItems = [];
    const seen = new Set();
    
    rawItems.forEach(item => {
        const desc = (item.description || '').trim();
        const details = (item.details || '').trim();
        const qty = parseFloat(item.quantity) || 0;
        const price = parseFloat(item.unit_price) || 0;
        const isSec = !!item.is_section;
        const isNote = !!item.is_note;

        const key = `${desc}|${details}|${qty}|${price}|${isSec}|${isNote}`;
        
        if (!seen.has(key)) {
            uniqueItems.push(item);
            seen.add(key);
        }
    });

    // Unnest salesperson details and zero_total from delivery_verification if they exist
    if (document.delivery_verification) {
        if (document.delivery_verification.salesperson_phone) document.salesperson_phone = document.delivery_verification.salesperson_phone;
        if (document.delivery_verification.salesperson_email) document.salesperson_email = document.delivery_verification.salesperson_email;
        if (document.delivery_verification.zero_total !== undefined || document.delivery_verification.is_zero_total !== undefined) {
            document.zero_total = Boolean(document.delivery_verification.zero_total || document.delivery_verification.is_zero_total);
            document.is_zero_total = document.zero_total;
        }
    }

    return { data: { ...document, items: uniqueItems }, error: itemsError };
};

/**
 * Adjust stock for catalog items when workflow line items are modified/deleted.
 * Stock is reduced for Job documents and standalone Tax Invoices.
 */
const adjustStockForWorkflowDocument = async (docData, newLineItems, isDelete = false) => {
    try {
        // Skip client-side stock adjustment if database trigger is active to prevent double adjusting
        const isMigrationSuccessful = typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('purchase_history_migration_v5') === 'done';
        if (isMigrationSuccessful) {
            return;
        }

        const docId = docData.id;
        if (!docId) return;

        const docType = docData.document_type;
        const jobId = docData.job_id;
        const assignedJobNo = docData.assigned_job_no;
        
        let isStockReducing = false;
        if (docType === 'Job') {
            isStockReducing = true;
        } else if (docType === 'Tax Invoice' && !jobId && !assignedJobNo) {
            isStockReducing = true;
        }

        if (!isStockReducing) return;

        // Fetch old line items from database
        const { data: oldItems } = await supabase
            .from('workflow_line_items')
            .select('item_id, quantity')
            .eq('document_id', docId);

        const stockChanges = {};

        // For delete, all old items are removed (quantity goes to 0, so change is -oldQty)
        if (isDelete) {
            if (oldItems) {
                oldItems.forEach(item => {
                    if (item.item_id) {
                        stockChanges[item.item_id] = (stockChanges[item.item_id] || 0) - (parseFloat(item.quantity) || 0);
                    }
                });
            }
        } else {
            // Old items subtract from net change (since we are replacing them)
            if (oldItems) {
                oldItems.forEach(item => {
                    if (item.item_id) {
                        stockChanges[item.item_id] = (stockChanges[item.item_id] || 0) - (parseFloat(item.quantity) || 0);
                    }
                });
            }
            // New items add to net change
            if (newLineItems) {
                newLineItems.forEach(item => {
                    if (item.item_id) {
                        stockChanges[item.item_id] = (stockChanges[item.item_id] || 0) + (parseFloat(item.quantity) || 0);
                    }
                });
            }
        }

        // Apply changes to catalog_items
        for (const itemId of Object.keys(stockChanges)) {
            const change = stockChanges[itemId];
            if (change !== 0) {
                const { data: catItem } = await supabase
                    .from('catalog_items')
                    .select('quantity')
                    .eq('id', itemId)
                    .single();
                
                if (catItem) {
                    const currentQty = parseFloat(catItem.quantity) || 0;
                    const newQty = currentQty - change; // subtract change because stock-reducing
                    await supabase
                        .from('catalog_items')
                        .update({ quantity: newQty })
                        .eq('id', itemId);
                }
            }
        }
    } catch (e) {
        console.error('Error adjusting stock for workflow document:', e);
    }
};

/**
 * Delete Document and its Line Items
 */
export const deleteWorkflowDocument = async (id) => {
    try {
        // Fetch document details first for stock adjustment
        const { data: docData } = await supabase
            .from('workflow_documents')
            .select('*')
            .eq('id', id)
            .single();

        if (docData) {
            await adjustStockForWorkflowDocument(docData, [], true);
        }

        // 1. Check for dependent documents (revisions that point to this as original)
        const { data: dependents } = await supabase
            .from('workflow_documents')
            .select('id, document_no')
            .eq('original_document_id', id);

        if (dependents && dependents.length > 0) {
            // Delete dependent revisions first
            for (const dep of dependents) {
                await deleteWorkflowDocument(dep.id);
            }
        }

        // 2. Delete line items
        const { error: itemError } = await supabase.from('workflow_line_items').delete().eq('document_id', id);
        if (itemError) {
            console.error("Error deleting items for document:", id, itemError);
        }

        // 3. Delete the document itself
        const { error: docError } = await supabase.from('workflow_documents').delete().eq('id', id);
        
        if (docError) {
            console.error("Supabase delete error:", docError);
            return { error: docError };
        }

        return { error: null };
    } catch (err) {
        console.error("Caught error in deleteWorkflowDocument:", err);
        return { error: err };
    }
};

/**
 * Save Document (Create or Update) + Sync Line Items
 */
export const saveWorkflowDocument = async (docData, lineItems) => {
    const { items, partners, contacts, vessels, work_locations, ...headerData } = docData;
    const isNew = !headerData.id;

    // Map gdrive_folder_id to drive_folder_id if only the former is provided
    if (headerData.gdrive_folder_id && !headerData.drive_folder_id) {
        headerData.drive_folder_id = headerData.gdrive_folder_id;
    }

    // Sanitize Document Header
    const validDocKeys = [
        'id', 'company_id', 'document_type', 'document_no', 'issue_date', 'expiry_date',
        'partner_id', 'contact_id', 'vessel_id', 'work_location_id',
        'salesperson_name', 'subject', 'customer_ref', 'currency', 'exchange_rate',
        'terms_conditions', 'notes', 'status', 'subtotal', 'tax_amount', 'total_amount',
        'internal_notes',
        'discount_amount', 'discount_percent',
        'customer_po_no', 'customer_po_date', 'customer_po_by_id', 'customer_po_attachment_url',
        'is_job', 'assigned_job_no', 'payment_terms',
        'original_document_id', 'revision_no', 'enquiry_id', 'job_id',
        'attachment_urls', 'delivery_verification', 'drive_folder_id',
        'signature_url', 'signed_by', 'is_signed'
    ];

    const sanitizedHeader = {};
    validDocKeys.forEach(key => {
        if (headerData[key] !== undefined) sanitizedHeader[key] = headerData[key];
    });

    // Always stamp updated_at so edits and amendments reflect their latest save timestamp
    sanitizedHeader.updated_at = new Date().toISOString();

    // Nest salesperson details into delivery_verification if they exist at top level
    if (headerData.salesperson_phone || headerData.salesperson_email) {
        sanitizedHeader.delivery_verification = {
            ...(sanitizedHeader.delivery_verification || {}),
            salesperson_phone: headerData.salesperson_phone,
            salesperson_email: headerData.salesperson_email
        };
    }

    // Nest zero_total (Customer to Pick Services) into delivery_verification
    if (headerData.zero_total !== undefined || headerData.is_zero_total !== undefined) {
        sanitizedHeader.delivery_verification = {
            ...(sanitizedHeader.delivery_verification || {}),
            zero_total: Boolean(headerData.zero_total || headerData.is_zero_total),
            is_zero_total: Boolean(headerData.zero_total || headerData.is_zero_total)
        };
    }

    // Ensure company_id has a reliable fallback
    if (!sanitizedHeader.company_id) {
        sanitizedHeader.company_id = headerData.company_id || '8431cd0b-7449-44a5-8213-2a8680d09ebe';
    }

    // Clean UUID fields (ensure null if empty/invalid)
    const uuidFields = [
        'partner_id', 'contact_id', 'vessel_id', 'work_location_id',
        'customer_po_by_id', 'original_document_id', 'enquiry_id', 'job_id'
    ];
    uuidFields.forEach(f => {
        if (sanitizedHeader[f] === '') sanitizedHeader[f] = null;
        else if (!sanitizedHeader[f]) sanitizedHeader[f] = null;
    });

    // Handle ID separately: if it's empty or null for a new record, delete it so DB can generate it
    if (!sanitizedHeader.id || sanitizedHeader.id === '') {
        delete sanitizedHeader.id;
    }

    // Clean Date fields (ensure null if empty)
    const dateFields = ['issue_date', 'expiry_date', 'customer_po_date'];
    dateFields.forEach(f => {
        if (sanitizedHeader[f] === '') sanitizedHeader[f] = null;
    });

    // Ensure numeric fields are actually numbers
    sanitizedHeader.subtotal = parseFloat(sanitizedHeader.subtotal) || 0;
    sanitizedHeader.tax_amount = parseFloat(sanitizedHeader.tax_amount) || 0;
    sanitizedHeader.total_amount = parseFloat(sanitizedHeader.total_amount) || 0;
    sanitizedHeader.exchange_rate = parseFloat(sanitizedHeader.exchange_rate) || 1.0;

    // Sync assigned_job_no for Job documents
    if (sanitizedHeader.document_type === 'Job') {
        sanitizedHeader.assigned_job_no = sanitizedHeader.document_no;
    }

    let oldJobNo = null;
    if (!isNew && sanitizedHeader.document_type === 'Job') {
        try {
            const { data: existingDoc } = await supabase
                .from('workflow_documents')
                .select('document_no')
                .eq('id', headerData.id)
                .maybeSingle();
            if (existingDoc) {
                oldJobNo = existingDoc.document_no;
            }
        } catch (err) {
            console.error("Failed to fetch existing job document for renaming:", err);
        }
    }

    let savedDoc;
    if (isNew) {
        // Double check document_no is set
        if (!sanitizedHeader.document_no) {
            throw new Error("Document number is required for saving.");
        }

        let insertRes = await supabase
            .from('workflow_documents')
            .insert([sanitizedHeader])
            .select()
            .maybeSingle();

        // If duplicate key error occurs, re-generate number and retry once
        if (insertRes.error && (insertRes.error.code === '23505' || insertRes.error.message?.includes('workflow_documents_document_no_key'))) {
            console.warn(`Duplicate key violation on ${sanitizedHeader.document_no}. Re-generating document number...`);
            const retryNo = await generateDocNumber(
                sanitizedHeader.company_id, 
                sanitizedHeader.document_type, 
                false, 
                null, 
                sanitizedHeader.assigned_job_no
            );
            sanitizedHeader.document_no = retryNo;
            if (sanitizedHeader.document_type === 'Job') {
                sanitizedHeader.assigned_job_no = retryNo;
            }
            insertRes = await supabase
                .from('workflow_documents')
                .insert([sanitizedHeader])
                .select()
                .maybeSingle();
        }

        if (insertRes.error) throw insertRes.error;
        savedDoc = insertRes.data;

        if (!savedDoc) {
            const { data: fetchedNew } = await supabase
                .from('workflow_documents')
                .select()
                .eq('document_no', sanitizedHeader.document_no)
                .maybeSingle();
            savedDoc = fetchedNew;
        }
    } else {
        let { data, error } = await supabase
            .from('workflow_documents')
            .update(sanitizedHeader)
            .eq('id', headerData.id)
            .select()
            .maybeSingle();
        if (error) throw error;

        // If update returned 0 rows (e.g. record not yet in DB or company_id filter issue), attempt upsert / doc_no match
        if (!data) {
            console.warn(`No workflow_document row updated for id: ${headerData.id}. Attempting upsert...`);
            const upsertRes = await supabase
                .from('workflow_documents')
                .upsert([sanitizedHeader], { onConflict: 'id' })
                .select()
                .maybeSingle();

            if (upsertRes.error) {
                // If onConflict 'id' failed, check if document_no exists
                const { data: byDocNo } = await supabase
                    .from('workflow_documents')
                    .select()
                    .eq('document_no', sanitizedHeader.document_no)
                    .maybeSingle();

                if (byDocNo) {
                    const retryUpdate = await supabase
                        .from('workflow_documents')
                        .update(sanitizedHeader)
                        .eq('id', byDocNo.id)
                        .select()
                        .maybeSingle();
                    data = retryUpdate.data || byDocNo;
                } else {
                    throw upsertRes.error;
                }
            } else {
                data = upsertRes.data;
            }
        }

        if (!data) {
            const { data: finalFetch } = await supabase
                .from('workflow_documents')
                .select()
                .or(`id.eq.${headerData.id},document_no.eq.${sanitizedHeader.document_no}`)
                .maybeSingle();
            data = finalFetch;
        }

        if (!data) {
            throw new Error(`Document save failed: Record ${headerData.id} (${sanitizedHeader.document_no}) could not be updated or persisted.`);
        }

        savedDoc = data;

        if (oldJobNo && oldJobNo !== savedDoc.document_no) {
            try {
                const oldSuffix = oldJobNo.includes('-') ? oldJobNo.substring(oldJobNo.indexOf('-') + 1) : oldJobNo;
                const newSuffix = savedDoc.document_no.includes('-') ? savedDoc.document_no.substring(savedDoc.document_no.indexOf('-') + 1) : savedDoc.document_no;

                // 1. Fetch all associated documents
                const { data: suiteDocs } = await supabase
                    .from('workflow_documents')
                    .select('id, document_no')
                    .eq('assigned_job_no', oldJobNo);

                if (suiteDocs && suiteDocs.length > 0) {
                    for (const doc of suiteDocs) {
                        const newDocNo = doc.document_no.replace(oldSuffix, newSuffix);
                        await supabase
                            .from('workflow_documents')
                            .update({ 
                                document_no: newDocNo,
                                assigned_job_no: savedDoc.document_no 
                            })
                            .eq('id', doc.id);
                    }
                }

                // 2. Propagate to legacy jobs table
                await supabase
                    .from('jobs')
                    .update({ job_no: savedDoc.document_no })
                    .eq('job_no', oldJobNo);
                    
                console.log(`Successfully renamed job suite and propagated from ${oldJobNo} to ${savedDoc.document_no}`);
            } catch (propErr) {
                console.error("Failed to propagate job rename:", propErr);
            }
        }
    }

    // Handle Line Items
    if (lineItems && lineItems.length >= 0) {
        // Run stock adjustment before we delete the old line items
        await adjustStockForWorkflowDocument(savedDoc, lineItems, false);

        // Deduplicate items before saving
        const uniqueItems = [];
        const seen = new Set();
        
        // Filter out completely empty items that aren't sections/notes
        const itemsToProcess = lineItems.filter(it => (it.description && it.description.trim()) || it.is_section || it.is_note);

        itemsToProcess.forEach(item => {
            const desc = (item.description || '').trim();
            const details = (item.details || '').trim();
            const qty = parseFloat(item.quantity) || 0;
            const price = parseFloat(item.unit_price) || 0;
            const isSec = !!item.is_section;
            const isNote = !!item.is_note;

            const key = `${desc}|${details}|${qty}|${price}|${isSec}|${isNote}`;
            
            if (!seen.has(key)) {
                uniqueItems.push({
                    document_id: savedDoc.id,
                    item_id: item.item_id || null,
                    description: desc,
                    details: details,
                    quantity: qty,
                    unit_price: price,
                    uom: item.uom || 'UNIT(S)',
                    amount: Math.round(qty * price * 100) / 100,
                    sort_order: uniqueItems.length,
                    tax_rate: parseFloat(item.tax_rate ?? 9) || 0,
                    tax_enabled: item.tax_enabled !== false,
                    is_section: isSec,
                    is_note: isNote
                });
                seen.add(key);
            }
        });

        if (!isNew) {
            const { error: delError } = await supabase
                .from('workflow_line_items')
                .delete()
                .eq('document_id', savedDoc.id);
            if (delError) {
                console.warn('Warning deleting old workflow_line_items:', delError);
            }
        }

        if (uniqueItems.length > 0) {
            const { error: itemError } = await supabase
                .from('workflow_line_items')
                .insert(uniqueItems);
            if (itemError) throw itemError;
        }
    }

    return { data: savedDoc, error: null };
};

/**
 * Upload Job Attachment to Supabase Storage
 */
export const uploadJobAttachment = async (file, companyId) => {
    const fileExt = file.name.split('.').pop();
    const fileName = `${companyId}/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
    const filePath = `jobs/${fileName}`;

    const { data, error } = await supabase.storage
        .from('workflow-attachments')
        .upload(filePath, file);

    if (error) {
        console.error("Upload error:", error);
        throw error;
    }

    const { data: { publicUrl } } = supabase.storage
        .from('workflow-attachments')
        .getPublicUrl(filePath);

    return publicUrl;
};

/**
 * Helper: Map V1 Enquiry to V2 Document Header
 */
const mapEnquiryToV2Header = (enq, nextNo, targetType = 'Quotation') => ({
    company_id: enq.company_id,
    document_type: targetType,
    document_no: nextNo,
    partner_id: enq.customer_id,
    contact_id: enq.contact_id,
    vessel_id: enq.vessel_id,
    work_location_id: enq.work_location_id,
    subject: enq.subject || `Ref: ${enq.enquiry_no}`,
    customer_ref: enq.customer_ref,
    status: 'Draft',
    currency: 'SGD',
    enquiry_id: enq.id
});

/**
 * Helper: Map Catalog Item to Workflow Line Item
 */
const mapCatalogItemToLineItem = (item, docId, index) => ({
    document_id: docId,
    item_id: item.id,
    description: item.name,
    details: item.specification || '',
    quantity: 1,
    unit_price: item.selling_price || 0,
    uom: 'UNIT(S)',
    amount: item.selling_price || 0,
    sort_order: index,
    tax_rate: 9,
    tax_enabled: true
});

/**
 * Convert V1 Enquiry -> V2 Document (Quotation)
 */
export const convertEnquiryToV2Document = async (enquiryId, targetType = 'Quotation') => {
    // 1. Fetch the V1 Enquiry
    const { data: enq, error: enqError } = await supabase
        .from('customer_enquiries')
        .select('*')
        .eq('id', enquiryId)
        .single();
    if (enqError) throw enqError;

    // 2. Generate Next Number for Target Type
    const nextNo = await generateDocNumber(enq.company_id, targetType);

    // 3. Prepare Header
    const docData = mapEnquiryToV2Header(enq, nextNo, targetType);

    // 4. Save Header
    const { data: savedDoc, error: saveError } = await supabase
        .from('workflow_documents')
        .insert([docData])
        .select()
        .single();
    if (saveError) throw saveError;

    // 5. Handle Line Items (if any)
    const v1Items = enq.catalog_items || [];
    if (v1Items.length > 0) {
        const itemsToInsert = v1Items.map((item, index) => mapCatalogItemToLineItem(item, savedDoc.id, index));

        const { error: itemError } = await supabase
            .from('workflow_line_items')
            .insert(itemsToInsert);
        if (itemError) throw itemError;
    }

    return savedDoc;
};

/**
 * Convert Shortlisted Supplier Quote -> V2 Document (Quotation for Customer)
 */
export const createQuotationFromSupplierQuote = async (quoteId) => {
    // 1. Fetch the Supplier Quote with Enquiry info
    const { data: quote, error: quoteError } = await supabase
        .from('supplier_quotes')
        .select(`*, enquiries:customer_enquiries(*)`)
        .eq('id', quoteId)
        .single();
    if (quoteError) throw quoteError;

    const enq = quote.enquiries;
    if (!enq) throw new Error("Linked enquiry not found");

    // 2. Generate Next Number for QTN
    const nextNo = await generateDocNumber(enq.company_id, 'Quotation');

    // 3. Prepare Header
    const docData = {
        company_id: enq.company_id,
        document_type: 'Quotation',
        document_no: nextNo,
        partner_id: enq.customer_id,
        contact_id: enq.contact_id,
        subject: `Ref: ${enq.enquiry_no} | Quotation based on Supplier Bid`,
        customer_ref: enq.customer_ref,
        status: 'Draft',
        currency: 'SGD',
        subtotal: quote.quote_amount || 0,
        total_amount: (quote.quote_amount || 0) * 1.09 // Add GST 9% by default
    };

    // 4. Save Header
    const { data: savedDoc, error: saveError } = await supabase
        .from('workflow_documents')
        .insert([docData])
        .select()
        .single();
    if (saveError) throw saveError;

    // 5. Handle Line Items (Map items from enquiry with supplier pricing)
    const v1Items = enq.catalog_items || [];
    if (v1Items.length > 0) {
        // Average the supplier price across items for simplicity in demo
        const avgPrice = (quote.quote_amount || 0) / v1Items.length;

        const itemsToInsert = v1Items.map((item, index) => ({
            document_id: savedDoc.id,
            item_id: item.id,
            description: item.name,
            details: item.specification || '',
            quantity: 1,
            unit_price: avgPrice,
            uom: 'UNIT(S)',
            amount: avgPrice,
            sort_order: index,
            tax_rate: 9,
            tax_enabled: true
        }));

        const { error: itemError } = await supabase
            .from('workflow_line_items')
            .insert(itemsToInsert);
        if (itemError) throw itemError;
    }

    return savedDoc;
};

/**
 * Convert Shortlisted Supplier Quote -> V2 Document (Purchase Order to Supplier)
 */
export const createSupplierPOFromSupplierQuote = async (quoteId) => {
    // 1. Fetch the Supplier Quote with Enquiry info
    const { data: quote, error: quoteError } = await supabase
        .from('supplier_quotes')
        .select(`*, enquiries:customer_enquiries(*)`)
        .eq('id', quoteId)
        .single();
    if (quoteError) throw quoteError;

    const enq = quote.enquiries;
    if (!enq) throw new Error("Linked enquiry not found");

    // 2. Generate Next Number for PO
    const nextNo = await generateDocNumber(enq.company_id, 'Purchase Order');

    // 3. Prepare Header
    const docData = {
        company_id: enq.company_id,
        document_type: 'Purchase Order',
        document_no: nextNo,
        partner_id: quote.supplier_id, // Important: Partner is the Supplier
        subject: `Order for: ${enq.enquiry_no} | ${enq.subject || ''}`,
        customer_ref: enq.customer_ref,
        status: 'Draft',
        currency: 'SGD',
        subtotal: quote.quote_amount || 0,
        total_amount: (quote.quote_amount || 0), // POs usually don't have GST added by us, but by supplier. Let's keep subtotal for now.
        enquiry_id: enq.id,
        vessel_id: enq.vessel_id,
        work_location_id: enq.work_location_id
    };

    // 4. Save Header
    const { data: savedDoc, error: saveError } = await supabase
        .from('workflow_documents')
        .insert([docData])
        .select()
        .single();
    if (saveError) throw saveError;

    // 5. Handle Line Items (Map items from enquiry with supplier pricing)
    const items = enq.catalog_items || [];
    if (items.length > 0) {
        // Average the supplier price across items if we can't map them 1:1
        const avgPrice = (quote.quote_amount || 0) / items.length;

        const itemsToInsert = items.map((item, index) => ({
            document_id: savedDoc.id,
            item_id: item.id || item.item_id || null,
            description: item.name || item.description,
            details: item.specification || item.details || '',
            quantity: item.qty || item.quantity || 1,
            unit_price: avgPrice,
            uom: item.unit || item.uom || 'UNIT(S)',
            amount: avgPrice * (item.qty || item.quantity || 1),
            sort_order: index,
            tax_rate: 0, // PO tax handled by supplier
            tax_enabled: false
        }));

        const { error: itemError } = await supabase
            .from('workflow_line_items')
            .insert(itemsToInsert);
        if (itemError) throw itemError;
    }

    return savedDoc;
};

/**
 * Create a Revision of an existing Document
 */
export const createDocumentRevision = async (docId) => {
    const { data: original, error: fetchErr } = await getWorkflowDocumentById(docId);
    if (fetchErr) throw fetchErr;

    const { items, id, created_at, updated_at, ...cleanHeader } = original;

    // 1. Mark original as Superseded (optional UI logic, but let's keep it active for history)
    // 2. Generate New Revision Number
    const revNo = await generateDocNumber(original.company_id, original.document_type, true, original.document_no);

    const newDocData = {
        ...cleanHeader,
        document_no: revNo,
        original_document_id: original.original_document_id || original.id,
        revision_no: (original.revision_no || 0) + 1,
        status: 'Draft',
        is_job: false,
        assigned_job_no: null,
        customer_po_no: null,
        customer_po_date: null,
        customer_po_by_id: null,
        customer_po_attachment_url: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
    };

    return await saveWorkflowDocument(newDocData, items);
};

/**
 * Duplicate a Document (Creates a brand new copy with a new number)
 */
export const duplicateWorkflowDocument = async (docId, overrides = {}) => {
    const { data: original, error: fetchErr } = await getWorkflowDocumentById(docId);
    if (fetchErr) throw fetchErr;

    const { items, id, created_at, updated_at, original_document_id, revision_no, document_no, ...cleanHeader } = original;

    // Determine target assigned_job_no (if duplicated within a Job suite)
    // For non-Job documents without explicit overrides, reset assigned_job_no to null
    // so it generates a fresh standard running number (e.g. QTN-YYMM-XXXX) instead of inheriting the old job number and letter suffix (e.g. QTN-2604-6057B)
    const targetType = overrides.document_type || original.document_type;
    let targetAssignedJobNo = null;
    if (overrides.assigned_job_no !== undefined) {
        targetAssignedJobNo = overrides.assigned_job_no;
    } else if (targetType === 'Job') {
        targetAssignedJobNo = null; // Will be assigned to new Job number during save
    } else {
        targetAssignedJobNo = null;
    }

    // Generate new Document Number
    const newNo = await generateDocNumber(original.company_id, targetType, false, null, targetAssignedJobNo);

    const newDocData = {
        ...cleanHeader,
        document_no: newNo,
        status: 'Draft', // Reset status for the duplicated document
        is_job: false,
        assigned_job_no: targetAssignedJobNo || null,
        customer_po_no: null,
        customer_po_date: null,
        customer_po_by_id: null,
        customer_po_attachment_url: null,
        drive_folder_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...overrides
    };

    // Clean up items for the new document (remove old IDs)
    const cleanItems = items.map(item => {
        const { id, document_id, created_at, ...cleanItem } = item;
        return cleanItem;
    });

    return await saveWorkflowDocument(newDocData, cleanItems);
};

/**
 * Convert Quotation to Active Job (v3)
 */
/**
 * Convert Quotation to Active Job (v3)
 * Automatically creates: ORA, DO, PRO, INV, PKL, and optionally CERT/SR
 */
export const convertQuotationToJob = async (quotationId, poData, options = {}) => {
    // 1. Fetch source quotation with items
    const { data: qtn, error: qtnErr } = await getWorkflowDocumentById(quotationId);
    if (qtnErr) throw qtnErr;
    if (qtn.is_job) throw new Error("This quotation has already been converted to a job.");

    // 2. Find Next Available Suite Number (Ensure all prefixes are free)
    let baseJobNo = await generateDocNumber(qtn.company_id, 'Job');
    let seqPart = baseJobNo.split('-').slice(1).join('-'); // YYMM-XXXX
    
    const { docPrefix, jobPrefix } = await getCompanyPrefixAndJobPrefix(qtn.company_id);
    const prefixes = [
        jobPrefix,
        ...['ORA', 'DO', 'PRO', 'INV', 'PKL', 'CERT', 'SR'].map(p => docPrefix ? `${docPrefix}${p}` : p)
    ];
    let attempts = 0;
    while (attempts < 20) {
        const targetNos = prefixes.map(p => `${p}-${seqPart}`);
        const { data: existing } = await supabase
            .from('workflow_documents')
            .select('document_no')
            .in('document_no', targetNos);
            
        if (!existing || existing.length === 0) break;
        
        // If any taken, increment the number part
        const parts = seqPart.split('-');
        const yyMM = parts[0];
        const num = parseInt(parts[1]);
        seqPart = `${yyMM}-${padZero(num + 1, 4)}`;
        attempts++;
    }
    
    const jobNo = `${jobPrefix}-${seqPart}`;

    // 3. Update Original Quotation
    const qtnUpdate = {
        ...qtn,
        is_job: true,
        assigned_job_no: jobNo,
        status: 'Confirmed',
        customer_po_no: poData.po_no,
        customer_po_date: poData.po_date,
        customer_po_by_id: poData.contact_id || qtn.contact_id,
        customer_po_attachment_url: poData.attachment_url,
        delivery_verification: {
            ...(qtn.delivery_verification || {}),
            po_description: poData.po_description,
            po_value: poData.po_value
        }
    };
    await saveWorkflowDocument(qtnUpdate, qtn.items);

    // 4. Batch Generate Master Job Record
    // (Previously this loop generated ORA, DO, PRO, INV, etc. Now it only generates the Job master)
    const docTypes = [
        { type: 'Job', prefix: jobPrefix } // Master Job Record
    ];

    let masterJobDoc = null;
    for (const doc of docTypes) {
        const newDocData = {
            ...qtn,
            id: undefined, // Force insert
            document_type: doc.type,
            document_no: `${doc.prefix}-${seqPart}`,
            assigned_job_no: jobNo,
            is_job: true,
            status: 'Draft',
            issue_date: new Date().toISOString().split('T')[0],
            customer_po_no: poData.po_no,
            customer_po_date: poData.po_date,
            customer_po_by_id: poData.contact_id || qtn.contact_id,
            customer_po_attachment_url: poData.attachment_url,
            delivery_verification: qtnUpdate.delivery_verification
        };
        
        const savedDoc = await saveWorkflowDocument(newDocData, qtn.items);
        if (doc.type === 'Job') {
            masterJobDoc = savedDoc;
        }
    }

    return { jobNo, jobId: masterJobDoc?.id };
};

/**
 * Revert a Job back to a Quotation
 * Clears job status and unlinks associated documents
 */
export const revertJobToQuotation = async (jobNo) => {
    // 1. Find all documents associated with this job number
    const { data: docs, error: fetchErr } = await supabase
        .from('workflow_documents')
        .select('id, document_type, document_no')
        .eq('assigned_job_no', jobNo);
    
    if (fetchErr) throw fetchErr;

    // 2. Identify the original Quotation and the derived documents
    // We look for QTN prefix. If not found, we might look for the earliest doc or just error.
    const quotation = docs.find(d => (d.document_no || '').startsWith('QTN'));
    const derivedIds = docs.filter(d => d.id !== quotation?.id).map(d => d.id);

    // 3. Reset the Quotation
    if (quotation) {
        await supabase
            .from('workflow_documents')
            .update({
                is_job: false,
                assigned_job_no: null,
                status: 'Draft',
                customer_po_no: null,
                customer_po_date: null,
                customer_po_by_id: null
            })
            .eq('id', quotation.id);
    }

    // 4. Delete derived documents (CEL/Job, ORA, DO, INV, etc.)
    if (derivedIds.length > 0) {
        // First delete their items
        await supabase.from('workflow_line_items').delete().in('document_id', derivedIds);
        // Then delete the documents
        await supabase.from('workflow_documents').delete().in('id', derivedIds);
    }

    return { success: true };
};

/**
 * Revert a Quotation back to an Enquiry
 */
export const revertQuotationToEnquiry = async (quotationId) => {
    const { data: qtn, error: qtnErr } = await getWorkflowDocumentById(quotationId);
    if (qtnErr) throw qtnErr;

    // 1. Generate new Enquiry Number
    const enqNo = await generateDocNumber(qtn.company_id, 'Enquiry');
    
    // 2. Prepare Enquiry Header
    const { items, id, created_at, updated_at, document_no, document_type, ...cleanHeader } = qtn;
    const newEnqData = {
        ...cleanHeader,
        document_type: 'Enquiry',
        document_no: enqNo,
        status: 'Draft',
        issue_date: new Date().toISOString().split('T')[0]
    };

    // 3. Save new Enquiry
    const { data: savedEnq, error: saveError } = await saveWorkflowDocument(newEnqData, items);
    if (saveError) throw saveError;

    // 4. Delete original Quotation
    await supabase.from('workflow_line_items').delete().eq('document_id', quotationId);
    await supabase.from('workflow_documents').delete().eq('id', quotationId);

    return savedEnq;
};

/**
 * Convert a Standalone Invoice to a Job Suite
 */
export const convertInvoiceToJob = async (invoiceId, poData = {}) => {
    const { data: inv, error: invErr } = await getWorkflowDocumentById(invoiceId);
    if (invErr) throw invErr;

    // 1. Generate Job Number Suite (CEL-YYMM-XXXX) with prefix checks
    let baseJobNo = await generateDocNumber(inv.company_id, 'Job');
    let seqPart = baseJobNo.split('-').slice(1).join('-'); // YYMM-XXXX
    
    const { docPrefix, jobPrefix } = await getCompanyPrefixAndJobPrefix(inv.company_id);
    const prefixes = [
        jobPrefix,
        ...['ORA', 'DO', 'PRO', 'INV', 'PKL', 'CERT', 'SR'].map(p => docPrefix ? `${docPrefix}${p}` : p)
    ];
    let attempts = 0;
    while (attempts < 20) {
        const targetNos = prefixes.map(p => `${p}-${seqPart}`);
        const { data: existing } = await supabase
            .from('workflow_documents')
            .select('document_no')
            .in('document_no', targetNos);
            
        if (!existing || existing.length === 0) break;
        
        // If any taken, increment the number part
        const parts = seqPart.split('-');
        const yyMM = parts[0];
        const num = parseInt(parts[1]);
        seqPart = `${yyMM}-${padZero(num + 1, 4)}`;
        attempts++;
    }

    const jobNo = `${jobPrefix}-${seqPart}`;

    // 2. Update Original Invoice to be part of the Job
    const invUpdate = {
        ...inv,
        is_job: true,
        assigned_job_no: jobNo,
        status: 'Confirmed',
        customer_po_no: poData.po_no || inv.customer_ref || 'PENDING',
        customer_po_date: poData.po_date || new Date().toISOString().split('T')[0]
    };
    await saveWorkflowDocument(invUpdate, inv.items);

    // 3. Create Master Job Record (CEL)
    const newJobData = {
        ...inv,
        id: undefined,
        document_type: 'Job',
        document_no: jobNo,
        assigned_job_no: jobNo,
        is_job: true,
        status: 'Draft',
        issue_date: new Date().toISOString().split('T')[0],
        customer_po_no: invUpdate.customer_po_no,
        customer_po_date: invUpdate.customer_po_date
    };
    const savedJob = await saveWorkflowDocument(newJobData, inv.items);

    return { jobNo, jobId: savedJob?.id };
};

/**
 * GDrive Folder Mapping Logic (v3)
 * Under Option B, all documents go to the root project folder, so this returns null.
 */
export const getGDriveFolderIdForStage = (stage) => {
    return null;
};

/**
 * Submit Mobile Proof of Delivery (v3)
 */
export const submitDeliveryProof = async (docId, proofData) => {
    const { signature_url, photos, gps, device_id } = proofData;

    const { data, error } = await supabase
        .from('workflow_documents')
        .update({
            customer_signature_url: signature_url,
            delivery_verification: {
                gps,
                device_id,
                network_timestamp: new Date().toISOString(),
                photos
            },
            status: 'Delivered'
        })
        .eq('id', docId)
        .select()
        .single();

    return { data, error };
};

/**
 * Record External Document (Service Report, Certificate, etc. from Drive)
 */
export const recordExternalDocument = async (docData) => {
    const { data, error } = await supabase
        .from('workflow_documents')
        .insert([docData])
        .select()
        .single();
    return { data, error };
};

/**
 * Convert Proforma Invoice to Tax Invoice
 */
export const convertProformaToTaxInvoice = async (proformaId) => {
    // 1. Fetch source proforma with items
    const { data: pro, error: proErr } = await getWorkflowDocumentById(proformaId);
    if (proErr) throw proErr;

    // 2. Generate Next Tax Invoice Number
    const invNo = await generateDocNumber(pro.company_id, 'Tax Invoice');

    // 3. Prepare New Tax Invoice Header
    const { id, created_at, updated_at, document_no, document_type, ...cleanHeader } = pro;
    const newInvData = {
        ...cleanHeader,
        document_type: 'Tax Invoice',
        document_no: invNo,
        status: 'Draft',
        issue_date: new Date().toISOString().split('T')[0]
    };

    // 4. Save New Document
    const { data: savedInv, error: saveError } = await saveWorkflowDocument(newInvData, pro.items);
    if (saveError) throw saveError;

    return savedInv;
};

/**
 * Get Document Counts and Summary for Dashboards
 */
export const getWorkflowCounts = async (companyId) => {
    try {
        const { data: all, error } = await supabase
            .from('workflow_documents')
            .select('document_type, status')
            .eq('company_id', companyId);

        if (error) throw error;

        const jobCount = all.filter(d => d.document_type === 'Job' && d.status === 'Active').length;

        return { all: all || [], jobCount };
    } catch (err) {
        console.error("Error fetching workflow counts:", err);
        return { all: [], jobCount: 0 };
    }
};

/**
 * Fetch all workflow documents that belong to the same job suite.
 * Documents are linked by assigned_job_no.
 * Returns them ordered by created_at ascending so sequence numbering
 * (DO #1, DO #2, Invoice #1 …) is stable and predictable.
 */
export const fetchSuiteDocuments = async (jobNo, companyId) => {
    if (!jobNo || !companyId) return { data: [], error: null };
    const { data, error } = await supabase
        .from('workflow_documents')
        .select(
            'id, document_no, document_type, status, total_amount, currency, issue_date, created_at, partner_id, tax_amount, attachment_urls'
        )
        .eq('assigned_job_no', jobNo)
        .eq('company_id', companyId)
        .order('created_at', { ascending: true });
    return { data: data || [], error };
};

/**
 * Fetch Quotations for Workflow Wizard Select Modal (Quote2Customers)
 */
export const fetchQuotationsForWizard = async (companyId) => {
    if (!companyId) return [];
    try {
        const { data, error } = await supabase
            .from('workflow_documents')
            .select(`
                *,
                partners!partner_id(id, name),
                vessels!vessel_id(id, vessel_name),
                work_locations!work_location_id(id, location_name),
                contacts!contact_id(id, name, email)
            `)
            .eq('company_id', companyId)
            .in('document_type', ['Quotation', 'Quote', 'Customer Quotation'])
            .order('created_at', { ascending: false });

        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching quotations for wizard:', err);
        return [];
    }
};

/**
 * Fetch full quotation details including line items for importing into wizard
 */
export const getFullQuotationDetails = async (quotationId) => {
    if (!quotationId) return null;
    try {
        const { data: doc, error: docErr } = await supabase
            .from('workflow_documents')
            .select('*')
            .eq('id', quotationId)
            .single();

        if (docErr || !doc) return null;

        const { data: items } = await supabase
            .from('workflow_line_items')
            .select('*')
            .eq('document_id', quotationId)
            .order('created_at', { ascending: true });

        return {
            ...doc,
            items: items || []
        };
    } catch (err) {
        console.error('Error fetching full quotation details:', err);
        return null;
    }
};

/**
 * Fetch Supplier Purchase Orders for Workflow Wizard Select Modal (PO 2 Suppliers)
 */
export const fetchSupplierPosForWizard = async (companyId) => {
    if (!companyId) return [];
    try {
        const { data, error } = await supabase
            .from('workflow_documents')
            .select(`
                *,
                partners!partner_id(id, name),
                vessels!vessel_id(id, vessel_name),
                contacts!contact_id(id, name, email)
            `)
            .eq('company_id', companyId)
            .in('document_type', ['Purchase Order', 'Supplier PO', 'PO', 'P.O. 2 Suppliers'])
            .order('created_at', { ascending: false });

        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching supplier POs for wizard:', err);
        return [];
    }
};

/**
 * Fetch full Supplier PO details including items
 */
export const getFullSupplierPoDetails = async (poId) => {
    if (!poId) return null;
    try {
        const { data: doc, error: docErr } = await supabase
            .from('workflow_documents')
            .select('*')
            .eq('id', poId)
            .single();

        if (docErr || !doc) return null;

        const { data: items } = await supabase
            .from('workflow_line_items')
            .select('*')
            .eq('document_id', poId)
            .order('created_at', { ascending: true });

        return {
            ...doc,
            items: items || []
        };
    } catch (err) {
        console.error('Error fetching supplier PO details:', err);
        return null;
    }
};

/**
 * Fetch all active jobs and enquiries for Whiteboard
 */
export const fetchWhiteboardJobs = async (companyId) => {
    try {
        // 1. Fetch full multi-entity dataset via searchMasterWorkflowLedger
        const res = await searchMasterWorkflowLedger({
            category: 'all',
            query: '',
            dateFrom: null,
            dateTo: null,
            status: 'all',
            limit: 300,
            companyId
        });
        
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
            return res.data;
        }

        // 2. Fallback to direct query on workflow_documents if searchMasterWorkflowLedger returned empty
        let query = supabase
            .from('workflow_documents')
            .select(`
                *,
                partners!partner_id(id, name, email),
                vessels!vessel_id(id, vessel_name)
            `)
            .order('created_at', { ascending: false })
            .limit(100);

        if (companyId) {
            query = query.eq('company_id', companyId);
        }

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('Error fetching whiteboard jobs:', err);
        return [];
    }
};

/**
 * Update Pipeline Stage for Whiteboard Drag-and-Drop or Manual Status Override
 */
export const updateJobPipelineStage = async (docId, newStage, isManual = true, notes = '') => {
    if (!docId || !newStage) return { success: false, error: 'Missing parameters' };
    try {
        const updateData = {
            doc_status: newStage,
            status: newStage,
            updated_at: new Date().toISOString()
        };

        // Try workflow_documents first
        const { data: wfDoc, error: wfErr } = await supabase
            .from('workflow_documents')
            .update(updateData)
            .eq('id', docId)
            .select()
            .maybeSingle();

        if (wfDoc && !wfErr) {
            return { success: true, data: wfDoc };
        }

        // If not in workflow_documents, try customer_enquiries
        const { data: enqDoc, error: enqErr } = await supabase
            .from('customer_enquiries')
            .update({ 
                status: newStage, 
                lifecycle_status: newStage === 'Paid & Closed' ? 'Closed' : (newStage === 'Job Initiated' ? 'Won / Converted' : 'Open'),
                updated_at: new Date().toISOString() 
            })
            .eq('id', docId)
            .select()
            .maybeSingle();

        if (enqDoc && !enqErr) {
            return { success: true, data: enqDoc };
        }

        // Try jobs table
        const { data: jobDoc, error: jobErr } = await supabase
            .from('jobs')
            .update({ 
                status: newStage, 
                updated_at: new Date().toISOString() 
            })
            .eq('id', docId)
            .select()
            .maybeSingle();

        if (jobDoc && !jobErr) {
            return { success: true, data: jobDoc };
        }

        return { success: true, data: { id: docId, stage: newStage } };
    } catch (err) {
        console.error('Error updating job pipeline stage:', err);
        return { success: false, error: err.message };
    }
};

/**
 * Fetch complete Eagle View data suite for a specific Job ID or Job Number.
 * Returns master job, linked enquiry, quotations, customer PO, supplier POs, DOs, invoices, and line items.
 */
export const getJobEagleViewData = async (jobIdOrNo) => {
    if (!jobIdOrNo) return { success: false, error: 'Missing job parameter' };
    try {
        // 1. Fetch Job document
        let query = supabase
            .from('workflow_documents')
            .select(`
                *,
                partners!partner_id(id, name),
                vessels!vessel_id(id, vessel_name),
                work_locations!work_location_id(id, location_name),
                contacts!contact_id(id, name, email)
            `);

        // Match by UUID or assigned_job_no/document_no
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobIdOrNo);
        if (isUuid) {
            query = query.or(`id.eq.${jobIdOrNo},assigned_job_no.eq.${jobIdOrNo}`);
        } else {
            query = query.or(`document_no.eq.${jobIdOrNo},assigned_job_no.eq.${jobIdOrNo}`);
        }

        const { data: matchedDocs, error: matchError } = await query;
        if (matchError) throw matchError;

        if (!matchedDocs || matchedDocs.length === 0) {
            return { success: false, error: 'Job document not found' };
        }

        // Identify primary Master Job doc
        const masterJob = matchedDocs.find(d => d.document_type === 'Job') || matchedDocs[0];
        const jobNo = masterJob.assigned_job_no || masterJob.document_no;

        // 2. Fetch all documents in the job suite by assigned_job_no or job_id
        const { data: suiteDocs, error: suiteError } = await supabase
            .from('workflow_documents')
            .select(`
                *,
                partners!partner_id(id, name),
                vessels!vessel_id(id, vessel_name),
                work_locations!work_location_id(id, location_name),
                contacts!contact_id(id, name, email)
            `)
            .or(`assigned_job_no.eq.${jobNo},job_id.eq.${masterJob.id},id.eq.${masterJob.id}`)
            .order('created_at', { ascending: true });

        if (suiteError) throw suiteError;

        // 3. Fetch all line items for all documents in the suite
        const docIds = (suiteDocs || []).map(d => d.id);
        let lineItems = [];
        if (docIds.length > 0) {
            const { data: items, error: itemsError } = await supabase
                .from('workflow_line_items')
                .select('*')
                .in('document_id', docIds)
                .order('sort_order', { ascending: true });
            
            if (!itemsError) lineItems = items || [];
        }

        // Attach items to their respective documents
        const docsWithItems = (suiteDocs || []).map(doc => ({
            ...doc,
            items: lineItems.filter(it => it.document_id === doc.id)
        }));

        // 4. Categorize document types
        const enquiryDoc = docsWithItems.find(d => d.document_type === 'Enquiry');
        const quotationDocs = docsWithItems.filter(d => d.document_type === 'Quotation');
        const customerPoDocs = docsWithItems.filter(d => d.document_type === 'Order Acknowledgment' || (d.document_type === 'Purchase Order' && d.partner_id === masterJob.partner_id));
        const supplierPoDocs = docsWithItems.filter(d => d.document_type === 'Purchase Order' && d.partner_id !== masterJob.partner_id);
        const doDocs = docsWithItems.filter(d => d.document_type === 'Delivery Order');
        const invoiceDocs = docsWithItems.filter(d => d.document_type === 'Tax Invoice' || d.document_type === 'Proforma Invoice');

        // Calculate Totals: Total Revenue is Invoice Amount, Total Expenses is Expenses + Credit Note Amount
        const customerBilledTotal = invoiceDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const creditNoteDocs = docsWithItems.filter(d => d.document_type === 'Credit Note');
        const creditNoteTotal = creditNoteDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const supplierPoTotal = supplierPoDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0) + creditNoteTotal;
        const grossProfit = customerBilledTotal - supplierPoTotal;
        const profitMargin = customerBilledTotal > 0 ? ((grossProfit / customerBilledTotal) * 100).toFixed(1) : '0.0';

        return {
            success: true,
            data: {
                masterJob,
                jobNo,
                allDocs: docsWithItems,
                enquiryDoc,
                quotationDocs,
                customerPoDocs,
                supplierPoDocs,
                creditNoteDocs,
                doDocs,
                invoiceDocs,
                metrics: {
                    billedTotal: customerBilledTotal,
                    supplierPoTotal: supplierPoTotal,
                    creditNoteTotal: creditNoteTotal,
                    grossProfit: grossProfit,
                    profitMarginPercent: profitMargin
                }
            }
        };
    } catch (err) {
        console.error('Error fetching job eagle view data:', err);
        return { success: false, error: err.message };
    }
};

/**
 * Fetch complete Eagle View data suite centered on an Customer Enquiry (or Job).
 * Resolves Enquiry -> RFQs/Bids -> Quote2Customers -> PO2 Suppliers -> Jobs -> Invoices -> Payment Proof.
 */
export const getEnquiryEagleViewSuite = async (enquiryIdOrNo) => {
    if (!enquiryIdOrNo) return { success: false, error: 'Missing enquiry or job identifier' };

    try {
        let enquiry = null;
        let job = null;
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(enquiryIdOrNo);

        // 1. Try finding in customer_enquiries first
        let enqQuery = supabase
            .from('customer_enquiries')
            .select(`
                *,
                customer:partners!customer_id(id, name, email1, phone1, address),
                vessel:vessels!vessel_id(id, vessel_name),
                contact:contacts!contact_id(id, name, email)
            `);

        if (isUuid) {
            enqQuery = enqQuery.or(`id.eq.${enquiryIdOrNo}`);
        } else {
            enqQuery = enqQuery.or(`enquiry_no.eq.${enquiryIdOrNo}`);
        }

        const { data: enqData } = await enqQuery.maybeSingle();
        if (enqData) {
            enquiry = enqData;
        } else {
            // Check if user passed a Job ID or Job Number
            let jobQuery = supabase
                .from('jobs')
                .select(`
                    *,
                    customer:partners!customer_id(id, name, email1),
                    vessel:vessels!vessel_id(id, vessel_name)
                `);
            if (isUuid) {
                jobQuery = jobQuery.or(`id.eq.${enquiryIdOrNo}`);
            } else {
                jobQuery = jobQuery.or(`job_no.eq.${enquiryIdOrNo}`);
            }
            const { data: jobData } = await jobQuery.maybeSingle();
            if (jobData) {
                job = jobData;
                if (jobData.enquiry_id) {
                    const { data: linkedEnq } = await supabase
                        .from('customer_enquiries')
                        .select(`
                            *,
                            customer:partners!customer_id(id, name, email1, phone1, address),
                            vessel:vessels!vessel_id(id, vessel_name),
                            contact:contacts!contact_id(id, name, email)
                        `)
                        .eq('id', jobData.enquiry_id)
                        .maybeSingle();
                    if (linkedEnq) enquiry = linkedEnq;
                }
            }
        }

        // If neither found, check workflow_documents directly
        let primaryDoc = null;
        if (!enquiry && !job) {
            let docQuery = supabase
                .from('workflow_documents')
                .select(`
                    *,
                    partners!partner_id(id, name, email1),
                    vessels!vessel_id(id, vessel_name),
                    contacts!contact_id(id, name, email)
                `);
            if (isUuid) {
                docQuery = docQuery.or(`id.eq.${enquiryIdOrNo}`);
            } else {
                docQuery = docQuery.or(`document_no.eq.${enquiryIdOrNo},assigned_job_no.eq.${enquiryIdOrNo}`);
            }
            const { data: matchedDoc } = await docQuery.maybeSingle();
            if (matchedDoc) {
                primaryDoc = matchedDoc;
                if (matchedDoc.enquiry_id) {
                    const { data: linkedEnq } = await supabase
                        .from('customer_enquiries')
                        .select(`
                            *,
                            customer:partners!customer_id(id, name, email1, phone1, address),
                            vessel:vessels!vessel_id(id, vessel_name),
                            contact:contacts!contact_id(id, name, email)
                        `)
                        .eq('id', matchedDoc.enquiry_id)
                        .maybeSingle();
                    if (linkedEnq) enquiry = linkedEnq;
                }
            }
        }

        if (!enquiry && !job && !primaryDoc) {
            return { success: false, error: `Record not found for "${enquiryIdOrNo}"` };
        }

        const enqId = enquiry?.id;
        const enqNo = enquiry?.enquiry_no;

        // 2. Fetch Supplier Quotes / RFQ bids
        let supplierQuotes = [];
        if (enqId) {
            const { data: sq } = await supabase
                .from('supplier_quotes')
                .select(`
                    *,
                    supplier:partners!supplier_id(id, name, email1, phone1)
                `)
                .eq('enquiry_id', enqId)
                .order('created_at', { ascending: false });
            if (sq) supplierQuotes = sq;
        }

        // 3. Find Linked Jobs record
        if (!job && enqId) {
            const { data: linkedJob } = await supabase
                .from('jobs')
                .select(`
                    *,
                    customer:partners!customer_id(id, name),
                    vessel:vessels!vessel_id(id, vessel_name)
                `)
                .eq('enquiry_id', enqId)
                .maybeSingle();
            if (linkedJob) job = linkedJob;
        }

        const effectiveJobNo = job?.job_no || primaryDoc?.assigned_job_no || enquiry?.assigned_job_no;

        // 4. Fetch all related workflow documents
        let suiteDocs = [];
        const filterConditions = [];
        if (enqId) filterConditions.push(`enquiry_id.eq.${enqId}`);
        if (enqNo) filterConditions.push(`customer_ref.eq.${enqNo}`, `document_no.eq.${enqNo}`);
        if (effectiveJobNo) filterConditions.push(`assigned_job_no.eq.${effectiveJobNo}`, `document_no.eq.${effectiveJobNo}`);
        if (job?.id) filterConditions.push(`job_id.eq.${job.id}`, `id.eq.${job.id}`);
        if (primaryDoc?.id) filterConditions.push(`id.eq.${primaryDoc.id}`);

        if (filterConditions.length > 0) {
            const { data: matchedWorkflowDocs } = await supabase
                .from('workflow_documents')
                .select(`
                    *,
                    partners!partner_id(id, name, email1),
                    vessels!vessel_id(id, vessel_name),
                    work_locations!work_location_id(id, location_name),
                    contacts!contact_id(id, name, email)
                `)
                .or(filterConditions.join(','))
                .order('created_at', { ascending: true });

            if (matchedWorkflowDocs) {
                // Deduplicate by ID
                const seen = new Set();
                suiteDocs = matchedWorkflowDocs.filter(d => {
                    if (seen.has(d.id)) return false;
                    seen.add(d.id);
                    return true;
                });
            }
        }

        // 5. Fetch line items for workflow documents
        const docIds = suiteDocs.map(d => d.id);
        let lineItems = [];
        if (docIds.length > 0) {
            const { data: items } = await supabase
                .from('workflow_line_items')
                .select('*')
                .in('document_id', docIds)
                .order('sort_order', { ascending: true });
            if (items) lineItems = items;
        }

        const docsWithItems = suiteDocs.map(doc => ({
            ...doc,
            items: lineItems.filter(it => it.document_id === doc.id)
        }));

        // 6. Categorize documents
        const customerId = enquiry?.customer_id || job?.customer_id || primaryDoc?.partner_id;
        const quotationDocs = docsWithItems.filter(d => d.document_type === 'Quotation');
        const supplierPoDocs = docsWithItems.filter(d => d.document_type === 'Purchase Order' && d.partner_id !== customerId);
        const customerPoDocs = docsWithItems.filter(d => d.document_type === 'Order Acknowledgment' || (d.document_type === 'Purchase Order' && d.partner_id === customerId));
        const jobDocs = docsWithItems.filter(d => d.document_type === 'Job' || d.is_job === true);
        const doDocs = docsWithItems.filter(d => d.document_type === 'Delivery Order');
        const invoiceDocs = docsWithItems.filter(d => d.document_type === 'Tax Invoice' || d.document_type === 'Proforma Invoice');
        const creditNoteDocs = docsWithItems.filter(d => d.document_type === 'Credit Note');

        // Master Job doc
        const masterJobDoc = jobDocs[0] || null;

        // 7. Calculate Financials
        const customerQuotedTotal = quotationDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const supplierPoTotal = supplierPoDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const customerBilledTotal = invoiceDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const creditNoteTotal = creditNoteDocs.reduce((sum, d) => sum + (parseFloat(d.total_amount) || 0), 0);
        const netRevenue = customerBilledTotal > 0 ? customerBilledTotal : customerQuotedTotal;
        const netCost = supplierPoTotal + creditNoteTotal;
        const grossProfit = netRevenue - netCost;
        const profitMargin = netRevenue > 0 ? ((grossProfit / netRevenue) * 100).toFixed(1) : '0.0';

        // 8. Lifecycle & Payment Status Resolution
        let lifecycle = 'Open';
        if (enquiry?.lifecycle_status) {
            lifecycle = enquiry.lifecycle_status;
        } else if (job || masterJobDoc || enquiry?.status === 'Converted') {
            lifecycle = 'Won / Converted';
        } else if (enquiry?.status === 'Closed' || enquiry?.status === 'Completed') {
            lifecycle = 'Closed';
        } else if (enquiry?.status === 'Lost' || enquiry?.status === 'Cancelled') {
            lifecycle = 'Lost';
        } else {
            lifecycle = 'Open';
        }

        let paymentStatus = enquiry?.payment_status || 'Pending';
        if (invoiceDocs.some(i => String(i.status).toLowerCase() === 'paid')) {
            paymentStatus = 'Received';
        } else if (invoiceDocs.some(i => String(i.status).toLowerCase() === 'partial')) {
            paymentStatus = 'Partial';
        }

        const fallbackEnquiry = enquiry || (primaryDoc ? {
            id: primaryDoc.id,
            enquiry_no: primaryDoc.document_no || primaryDoc.assigned_job_no || 'Document',
            subject: primaryDoc.subject || 'Document Details',
            customer: primaryDoc.partners || null,
            vessel: primaryDoc.vessels || null,
            gdrive_folder_id: primaryDoc.gdrive_folder_id || primaryDoc.drive_folder_id || null,
            status: primaryDoc.status || 'Active'
        } : null);

        return {
            success: true,
            data: {
                enquiry: fallbackEnquiry,
                primaryDoc: primaryDoc || null,
                job: job || masterJobDoc,
                jobNo: effectiveJobNo || (primaryDoc?.assigned_job_no || ''),
                allDocs: docsWithItems,
                supplierQuotes,
                quotationDocs,
                supplierPoDocs,
                customerPoDocs,
                jobDocs,
                doDocs,
                invoiceDocs,
                creditNoteDocs,
                lifecycle,
                paymentStatus,
                paymentProofUrl: enquiry?.payment_proof_url || null,
                metrics: {
                    quotedTotal: customerQuotedTotal,
                    supplierPoTotal,
                    billedTotal: customerBilledTotal,
                    creditNoteTotal,
                    grossProfit,
                    profitMarginPercent: profitMargin,
                    rfqCount: supplierQuotes.length,
                    receivedQuotesCount: supplierQuotes.filter(q => q.status === 'Quoted' || q.status === 'Received').length
                }
            }
        };
    } catch (err) {
        console.error('Error in getEnquiryEagleViewSuite:', err);
        return { success: false, error: err.message };
    }
};

/**
 * 1-Click Convert / Create Job from Enquiry
 * Generates official Job No (CEL-YYMM-XXXX), saves to `jobs` & `workflow_documents`, updates enquiry.
 */
export const createJobFromEnquiry = async (enquiryId, companyId) => {
    if (!enquiryId) throw new Error('Missing enquiry ID');

    // 1. Fetch Enquiry
    const { data: enq, error: enqErr } = await supabase
        .from('customer_enquiries')
        .select('*')
        .eq('id', enquiryId)
        .single();
    if (enqErr) throw enqErr;

    const effCompanyId = companyId || enq.company_id || '8431cd0b-7449-44a5-8213-2a8680d09ebe';

    // 2. Generate Next Job Number (e.g. CEL-2607-6095)
    const nextJobNo = await generateDocNumber(effCompanyId, 'Job');

    // 3. Create record in legacy / mobile `jobs` table
    const jobPayload = {
        company_id: effCompanyId,
        job_no: nextJobNo,
        customer_id: enq.customer_id,
        vessel_id: enq.vessel_id,
        description: enq.subject || `Service Job from Enquiry ${enq.enquiry_no}`,
        enquiry_id: enq.id,
        status: 'Active',
        created_at: new Date().toISOString()
    };

    const { data: savedJob, error: jobInsertErr } = await supabase
        .from('jobs')
        .insert([jobPayload])
        .select()
        .single();

    if (jobInsertErr) {
        console.warn('Jobs table insert note:', jobInsertErr);
    }

    const jobId = savedJob?.id || crypto.randomUUID?.() || undefined;

    // 4. Create master Job record in `workflow_documents`
    const wfJobPayload = {
        company_id: effCompanyId,
        document_type: 'Job',
        document_no: nextJobNo,
        assigned_job_no: nextJobNo,
        partner_id: enq.customer_id,
        contact_id: enq.contact_id,
        vessel_id: enq.vessel_id,
        work_location_id: enq.work_location_id,
        subject: enq.subject || `Job Suite: ${nextJobNo}`,
        customer_ref: enq.customer_ref || enq.enquiry_no,
        status: 'Active',
        is_job: true,
        enquiry_id: enq.id,
        job_id: jobId,
        created_at: new Date().toISOString()
    };

    const { data: savedWfJob, error: wfErr } = await supabase
        .from('workflow_documents')
        .insert([wfJobPayload])
        .select()
        .single();

    if (wfErr) throw wfErr;

    // 5. Update customer_enquiries to 'Converted' and record assigned_job_no
    await supabase
        .from('customer_enquiries')
        .update({
            status: 'Converted',
            lifecycle_status: 'Won / Converted',
            assigned_job_no: nextJobNo
        })
        .eq('id', enquiryId);

    // 6. Link any existing quotations or POs with this enquiry to the new Job No
    await supabase
        .from('workflow_documents')
        .update({ assigned_job_no: nextJobNo, job_id: jobId })
        .eq('enquiry_id', enquiryId);

    return {
        success: true,
        jobNo: nextJobNo,
        job: savedWfJob || savedJob
    };
};

/**
 * Update Enquiry Payment Status, Payment Proof, or Lifecycle Status
 */
export const updateEnquiryPaymentAndLifecycle = async (enquiryId, { paymentStatus, paymentProofUrl, lifecycleStatus, notes }) => {
    if (!enquiryId) throw new Error('Missing enquiry ID');

    const updateData = { updated_at: new Date().toISOString() };
    if (paymentStatus) updateData.payment_status = paymentStatus;
    if (paymentProofUrl !== undefined) updateData.payment_proof_url = paymentProofUrl;
    if (lifecycleStatus) {
        updateData.lifecycle_status = lifecycleStatus;
        if (lifecycleStatus === 'Closed') updateData.status = 'Closed';
        if (lifecycleStatus === 'Won / Converted') updateData.status = 'Converted';
        if (lifecycleStatus === 'Lost') updateData.status = 'Lost';
    }
    if (notes !== undefined) updateData.notes = notes;

    const { data, error } = await supabase
        .from('customer_enquiries')
        .update(updateData)
        .eq('id', enquiryId)
        .select()
        .single();

    if (error) throw error;
    return { success: true, data };
};

/**
 * Search Master Workflow Ledger across enquiries, jobs, quotations, and POs
 * Supports Category, Keyword / Description, Period (Date Range), and Status filtering.
 */
export const searchMasterWorkflowLedger = async ({
    category = 'all',
    query = '',
    dateFrom = null,
    dateTo = null,
    status = 'all',
    companyId = null,
    limit = 100
}) => {
    try {
        const results = [];
        const effCompanyId = companyId || '8431cd0b-7449-44a5-8213-2a8680d09ebe';
        const searchTerm = query ? `%${query.trim()}%` : null;

        // 1. Query Customer Enquiries
        if (category === 'all' || category === 'enquiries') {
            let enqQ = supabase
                .from('customer_enquiries')
                .select(`
                    id, enquiry_no, subject, details, status, payment_status, lifecycle_status,
                    created_at, due_date, customer_ref, catalog_items, gdrive_folder_id,
                    customer:partners!customer_id(id, name),
                    vessel:vessels!vessel_id(id, vessel_name)
                `)
                .order('created_at', { ascending: false })
                .limit(limit);

            if (effCompanyId) enqQ = enqQ.eq('company_id', effCompanyId);
            if (dateFrom) enqQ = enqQ.gte('created_at', `${dateFrom}T00:00:00.000Z`);
            if (dateTo) enqQ = enqQ.lte('created_at', `${dateTo}T23:59:59.999Z`);

            if (searchTerm) {
                enqQ = enqQ.or(`enquiry_no.ilike.${searchTerm},subject.ilike.${searchTerm},customer_ref.ilike.${searchTerm},details.ilike.${searchTerm}`);
            }

            const { data: enqs } = await enqQ;
            if (enqs) {
                enqs.forEach(e => {
                    let desc = e.subject || '';
                    if (e.catalog_items && Array.isArray(e.catalog_items) && e.catalog_items.length > 0) {
                        const itemNames = e.catalog_items.map(it => it.name).filter(Boolean).join(', ');
                        if (itemNames) desc = `${desc ? desc + ' • ' : ''}${itemNames}`;
                    }
                    results.push({
                        id: e.id,
                        enquiryId: e.id,
                        type: 'Enquiry',
                        category: 'enquiry',
                        refNo: e.enquiry_no,
                        title: e.subject || 'Customer Sourcing Enquiry',
                        client: e.customer?.name || 'Walk-in Client',
                        vessel: e.vessel?.vessel_name || '—',
                        description: desc,
                        date: e.created_at,
                        amount: null,
                        status: e.status || 'Draft',
                        lifecycle: e.lifecycle_status || (e.status === 'Converted' ? 'Won / Converted' : 'Open'),
                        paymentStatus: e.payment_status || 'Pending',
                        gdrive_folder_id: e.gdrive_folder_id || null,
                        link: `/workflows/eagle-view/${e.id}`
                    });
                });
            }
        }

        // 2. Query Jobs (CEL-26 ONLY)
        if (category === 'all' || category === 'jobs') {
            const seenJobNos = new Set();

            // A. Query jobs table
            let jobTableQ = supabase
                .from('jobs')
                .select(`
                    id, job_no, description, status, created_at, enquiry_id, po_amount, gdrive_folder_id,
                    customer:partners!customer_id(id, name),
                    vessel:vessels!vessel_id(id, vessel_name)
                `)
                .ilike('job_no', 'CEL-26%')
                .order('created_at', { ascending: false })
                .limit(limit);

            if (effCompanyId) jobTableQ = jobTableQ.eq('company_id', effCompanyId);
            if (dateFrom) jobTableQ = jobTableQ.gte('created_at', `${dateFrom}T00:00:00.000Z`);
            if (dateTo) jobTableQ = jobTableQ.lte('created_at', `${dateTo}T23:59:59.999Z`);
            if (searchTerm) {
                jobTableQ = jobTableQ.or(`job_no.ilike.${searchTerm},description.ilike.${searchTerm}`);
            }

            const { data: jobsList } = await jobTableQ;
            if (jobsList) {
                jobsList.forEach(j => {
                    if (!j.job_no || !j.job_no.startsWith('CEL-26')) return;
                    seenJobNos.add(j.job_no);
                    results.push({
                        id: j.id,
                        enquiryId: j.enquiry_id || j.id,
                        jobId: j.id,
                        type: 'Job',
                        category: 'job',
                        refNo: j.job_no,
                        title: j.description || `Job ${j.job_no}`,
                        client: j.customer?.name || '—',
                        vessel: j.vessel?.vessel_name || '—',
                        description: j.description || '',
                        date: j.created_at,
                        amount: j.po_amount ? `SGD ${parseFloat(j.po_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : null,
                        status: j.status || 'Active',
                        lifecycle: j.status === 'Completed' ? 'Closed' : 'Active',
                        paymentStatus: j.status === 'Paid' ? 'Received' : 'Pending',
                        gdrive_folder_id: j.gdrive_folder_id || null,
                        link: `/workflows/eagle-view/${j.enquiry_id || j.id}`
                    });
                });
            }

            // B. Query workflow_documents where document_type = 'Job' with CEL-26
            let wfJobQ = supabase
                .from('workflow_documents')
                .select(`
                    id, document_no, document_type, assigned_job_no, subject, status,
                    total_amount, currency, created_at, enquiry_id, job_id, customer_ref,
                    gdrive_folder_id, drive_folder_id,
                    partners!partner_id(id, name),
                    vessels!vessel_id(id, vessel_name)
                `)
                .eq('document_type', 'Job')
                .or('document_no.ilike.CEL-26%,assigned_job_no.ilike.CEL-26%')
                .order('created_at', { ascending: false })
                .limit(limit);

            if (effCompanyId) wfJobQ = wfJobQ.eq('company_id', effCompanyId);
            if (dateFrom) wfJobQ = wfJobQ.gte('created_at', `${dateFrom}T00:00:00.000Z`);
            if (dateTo) wfJobQ = wfJobQ.lte('created_at', `${dateTo}T23:59:59.999Z`);
            if (searchTerm) {
                wfJobQ = wfJobQ.or(`document_no.ilike.${searchTerm},assigned_job_no.ilike.${searchTerm},subject.ilike.${searchTerm},customer_ref.ilike.${searchTerm}`);
            }

            const { data: wfJobs } = await wfJobQ;
            if (wfJobs) {
                wfJobs.forEach(d => {
                    const celJobNo = (d.assigned_job_no && d.assigned_job_no.startsWith('CEL-26'))
                        ? d.assigned_job_no
                        : (d.document_no && d.document_no.startsWith('CEL-26') ? d.document_no : null);
                    
                    if (!celJobNo || seenJobNos.has(celJobNo)) return;
                    seenJobNos.add(celJobNo);

                    results.push({
                        id: d.id,
                        enquiryId: d.enquiry_id || d.id,
                        jobId: d.job_id || d.id,
                        type: 'Job',
                        category: 'job',
                        refNo: celJobNo,
                        title: d.subject || `Job ${celJobNo}`,
                        client: d.partners?.name || '—',
                        vessel: d.vessels?.vessel_name || '—',
                        description: d.subject || '',
                        date: d.created_at,
                        amount: d.total_amount ? `${d.currency || 'SGD'} ${parseFloat(d.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : null,
                        status: d.status || 'Active',
                        lifecycle: d.status === 'Paid' ? 'Closed' : 'Active',
                        paymentStatus: d.status === 'Paid' ? 'Received' : 'Pending',
                        gdrive_folder_id: d.gdrive_folder_id || d.drive_folder_id || null,
                        link: `/workflows/eagle-view/${d.enquiry_id || d.id}`
                    });
                });
            }
        }

        // 3. Query Quotations and POs
        if (category === 'all' || category === 'quotations' || category === 'pos') {
            let docQ = supabase
                .from('workflow_documents')
                .select(`
                    id, document_no, document_type, assigned_job_no, subject, status,
                    total_amount, currency, created_at, enquiry_id, job_id, customer_ref,
                    gdrive_folder_id, drive_folder_id,
                    partners!partner_id(id, name),
                    vessels!vessel_id(id, vessel_name)
                `)
                .order('created_at', { ascending: false })
                .limit(limit);

            if (effCompanyId) docQ = docQ.eq('company_id', effCompanyId);
            if (dateFrom) docQ = docQ.gte('created_at', `${dateFrom}T00:00:00.000Z`);
            if (dateTo) docQ = docQ.lte('created_at', `${dateTo}T23:59:59.999Z`);

            if (category === 'quotations') {
                docQ = docQ.eq('document_type', 'Quotation');
            } else if (category === 'pos') {
                docQ = docQ.eq('document_type', 'Purchase Order');
            } else {
                // When category === 'all', include only Quotations and POs (Jobs already queried above)
                docQ = docQ.in('document_type', ['Quotation', 'Purchase Order']);
            }

            if (searchTerm) {
                docQ = docQ.or(`document_no.ilike.${searchTerm},assigned_job_no.ilike.${searchTerm},subject.ilike.${searchTerm},customer_ref.ilike.${searchTerm}`);
            }

            const { data: docs } = await docQ;
            if (docs) {
                docs.forEach(d => {
                    results.push({
                        id: d.id,
                        enquiryId: d.enquiry_id || d.id,
                        jobId: d.job_id || null,
                        type: d.document_type || 'Document',
                        category: d.document_type === 'Quotation' ? 'quotation' : 'po',
                        refNo: d.document_no || d.assigned_job_no,
                        title: d.subject || `${d.document_type} Record`,
                        client: d.partners?.name || '—',
                        vessel: d.vessels?.vessel_name || '—',
                        description: d.subject || '',
                        date: d.created_at,
                        amount: d.total_amount ? `${d.currency || 'SGD'} ${parseFloat(d.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : null,
                        status: d.status || 'Active',
                        lifecycle: d.status === 'Paid' ? 'Closed' : 'Active',
                        paymentStatus: d.status === 'Paid' ? 'Received' : 'Pending',
                        gdrive_folder_id: d.gdrive_folder_id || d.drive_folder_id || null,
                        link: `/workflows/eagle-view/${d.enquiry_id || d.id}`
                    });
                });
            }
        }

        // Apply status filter if set
        let filtered = results;
        if (status !== 'all') {
            const lowStatus = status.toLowerCase();
            filtered = filtered.filter(r => 
                String(r.status).toLowerCase().includes(lowStatus) ||
                String(r.lifecycle).toLowerCase().includes(lowStatus) ||
                String(r.paymentStatus).toLowerCase().includes(lowStatus)
            );
        }

        // Sort by Date Descending
        filtered.sort((a, b) => new Date(b.date) - new Date(a.date));

        return { success: true, data: filtered };
    } catch (err) {
        console.error('Error in searchMasterWorkflowLedger:', err);
        return { success: false, error: err.message, data: [] };
    }
};
