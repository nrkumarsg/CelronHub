import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
    Save, ArrowLeft, Plus, Trash2,
    Printer, Send, X, Package,
    FileText, Calculator, Ship,
    MoreHorizontal, Search, Settings,
    ChevronDown, CreditCard, User, Users, MapPin, Paperclip, Pencil, Sparkles, Edit2,
    FileCheck, Play, RefreshCw, AlertCircle, Loader2,
    ExternalLink, Folder, File as FileIcon, HardDrive, Upload, UploadCloud, MessageSquare, Smartphone,
    ArrowRightLeft,
    CheckCircle,
    CheckCircle2,
    Copy,
    Users2,
    Eye,
    EyeOff,
    Info,
    Image, FolderOpen, DollarSign,
    List, TrendingUp, TrendingDown, Percent,
    Truck, RotateCcw, ArrowDownRight, Calendar,
    Briefcase, LayoutDashboard, AlertTriangle
} from 'lucide-react';
import GoogleCalendarReminderModal from '../../components/common/GoogleCalendarReminderModal';
import SearchableSelect from '../../components/common/SearchableSelect';
import { getExchangeRateWithGemini } from '../../lib/geminiService';
import { listFolderContent, uploadFileToDrive, deleteFile, getOrCreateFolder, provisionFullProjectStructure, provisionPartnerStructure, moveFolder, copyFile } from '../../lib/driveService';
import SmartUploadPanel from '../../components/upload/SmartUploadPanel';
import { validateToken, connectGoogleAPI, getStoredToken, performOCR, isTokenValid } from '../../lib/googleAuthService';
import SmartEnquiryParserModal from '../../components/workflow/SmartEnquiryParserModal';
import SmartAttachmentDropzone from '../../components/common/SmartAttachmentDropzone';
import { useAuth } from '../../contexts/AuthContext';
import {
    getWorkflowDocumentById,
    getWorkflowDocuments,
    saveWorkflowDocument,
    generateDocNumber,
    createDocumentRevision,
    convertQuotationToJob,
    revertJobToQuotation,
    revertQuotationToEnquiry,
    convertInvoiceToJob,
    convertProformaToTaxInvoice,
    getGDriveFolderIdForStage,
    duplicateWorkflowDocument,
    deleteWorkflowDocument,
    fetchSuiteDocuments
} from '../../lib/workflowV2Service';

import { getPartners, getContacts, getContactsByPartner, getDocumentSettings, getJobMajorCategories, saveJobMajorCategory } from '../../lib/store';
import { getCatalogItems, getAllCatalogItemsForExport } from '../../lib/catalogService';
import { supabase } from '../../lib/supabase';
import { getJobExpenses, saveJobExpense, deleteJobExpense } from '../../lib/jobExpenseService';
import { getJobPayments, saveCustomerPayment, saveSupplierPayment, deletePayment } from '../../lib/paymentService';
import {
    Modal,
    QuickPartnerAdd,
    QuickContactAdd,
    QuickPartnerContactDualAdd,
    QuickVesselAdd,
    QuickWorkLocationAdd,
    QuickExpenseAdd,
    QuickJobMajorAdd
} from '../../components/workflow/QuickAddForms';
import FloatingControlHub from '../../components/FloatingControlHub';
import ReceivePaymentModal from '../../components/workflow/ReceivePaymentModal';
import RichTextEditor from '../../components/common/RichTextEditor';
import { ITEM_UNITS } from '../../utils/units';

const NOTES_PRESETS = {
    'General': `Please ensure all documents are referenced with the enquiry number.<br/>All goods must be securely packed for sea transport.`,
    'Delivery': `Delivery must be made to:<br/>Celron Enterprises Pte Ltd<br/>10, Jln, Besar, "Sim Lim Tower", #03-05, Singapore 208787`,
    'Payment': `Payment will be processed via telegraphic transfer upon receipt of original invoices and delivery orders.`
};

const DEFAULT_JOB_MAJORS = [
    "PCB Repair",
    "Supply Spares",
    "Automation Services",
    "Manpower Supply",
    "Annual Calibration"
];

const TC_PRESETS = {
    'Enquiry': `1. PLEASE QUOTE YOUR BEST PRICE AND EARLIEST DELIVERY.
2. QUOTATION SHOULD BE VALID FOR AT LEAST 30 DAYS.
3. SPECIFY LEAD TIME AND COUNTRY OF ORIGIN.
4. PRICES SHOULD BE IN SGD/USD AS SPECIFIED.`,
    'Quotation': `1. VALIDITY: 30 DAYS FROM DATE OF QUOTATION.
2. DELIVERY: TO BE ADVISED UPON ORDER CONFIRMATION.
3. PAYMENT TERMS: 30 DAYS FROM DATE OF INVOICE (SUBJECT TO CREDIT APPROVAL).
4. WARRANTY: 6 MONTHS AGAINST MANUFACTURING DEFECTS.`,
    'Purchase Order': `1. DELIVERY DATE MUST BE STRICTLY ADHERED TO.
2. QUALITY MUST CONFORM TO SPECIFICATIONS PROVIDED.
3. PACKING LIST AND INVOICE MUST ACCOMPANY THE GOODS.
4. PAYMENT TERMS AS PER AGREED UPON TERMS.`
};
import WorkflowDocumentLayout from '../../components/workflow/WorkflowDocumentLayout';
import html2pdf from 'html2pdf.js';
import { generateSleekPDF } from '../../lib/pdfGeneratorV2';
import { WhatsAppShareModal } from '../../components/workflow/WhatsAppShareModal';
import SmartOCRModal from '../../components/common/SmartOCRModal';
import DeliveryOrderLabelModal from '../../components/workflow/DeliveryOrderLabelModal';

const resolveDocType = (slug) => {
    if (!slug) return 'Enquiry';
    const s = slug.toLowerCase();
    const map = {
        'enquiry': 'Enquiry',
        'quotation': 'Quotation',
        'purchase-order': 'Purchase Order',
        'delivery-order': 'Delivery Order',
        'service-report': 'Service Report',
        'certificate': 'Certificate',
        'proforma-invoice': 'Proforma Invoice',
        'packing-list': 'Packing List',
        'tax-invoice': 'Tax Invoice',
        'credit-note': 'Credit Note',
        'payment-received': 'Payment Received',
        'statement-of-account': 'Statement of Account',
        'soa': 'Statement of Account',
        'job': 'Job',
        'order-acknowledgment': 'Order Acknowledgment'
    };
    if (map[s]) return map[s];
    return slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};

export const calculateDueDateFromTerms = (issueDateStr, termsStr) => {
    if (!issueDateStr) return '';
    const datePart = String(issueDateStr).split('T')[0];
    const parts = datePart.split('-');
    if (parts.length !== 3) return issueDateStr;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const dateObj = new Date(year, month, day);
    if (isNaN(dateObj.getTime())) return issueDateStr;

    const t = (termsStr || '').trim().toLowerCase();
    let daysToAdd = 30; // standard fallback

    if (!t) {
        daysToAdd = 30;
    } else if (
        t === 'cod' || 
        t.includes('cash on delivery') || 
        t.includes('immediate') || 
        t.includes('cash') || 
        t.includes('advance') || 
        t.includes('balance cod') ||
        t.includes('on cod')
    ) {
        daysToAdd = 0;
    } else {
        const match = t.match(/(\d+)\s*(?:days?|day|d)?/i);
        if (match) {
            daysToAdd = parseInt(match[1], 10);
        } else {
            daysToAdd = 0;
        }
    }

    dateObj.setDate(dateObj.getDate() + daysToAdd);
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
};

const buildInitialFormData = (docType, profile, defaultIssue, defaultExpiry, defaultTerms = '') => {
    const isAnithaDoc = ['Tax Invoice', 'Credit Note', 'Purchase Order', 'Delivery Order', 'Proforma Invoice', 'Packing List', 'Statement Of Account', 'Order Acknowledgment'].includes(docType);
    const issueDateStr = defaultIssue ? defaultIssue.toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
    const initialTerms = defaultTerms || ((docType === 'Tax Invoice' || docType === 'Delivery Order') ? 'COD' : '30 Days');
    const expiryDateStr = defaultExpiry ? defaultExpiry.toISOString().split('T')[0] : calculateDueDateFromTerms(issueDateStr, initialTerms);

    return {
        document_type: docType,
        document_no: '',
        job_id: '',
        enquiry_id: '',
        issue_date: issueDateStr,
        expiry_date: expiryDateStr,
        partner_id: '',
        contact_id: '',
        vessel_id: '',
        work_location_id: '',
        salesperson_name: isAnithaDoc ? 'ANITHA' : (profile?.full_name || 'N.R.KUMAR'),
        salesperson_phone: isAnithaDoc ? '+6591090347' : (profile?.phone || '+6597685891'),
        salesperson_email: isAnithaDoc ? 'accounts@celron.net' : (profile?.professional_email || 'sales@celron.net'),
        subject: '',
        customer_ref: 'WALK IN',
        original_invoice_no: '',
        currency: 'SGD',
        exchange_rate: 1.0,
        base_currency: 'SGD',
        tax_type: 'GST',
        tax_rate: 9,
        discount: 0,
        status: 'Draft',
        terms: TC_PRESETS[docType] || '',
        notes: '',
        vessel_name: '',
        location_name: '',
        customer_name: '',
        subtotal: 0,
        tax_amount: 0,
        total_amount: 0,
        discount_amount: 0,
        discount_percent: 0,
        customer_po_no: '',
        customer_po_date: '',
        customer_po_by_id: '',
        customer_po_attachment_url: '',
        is_job: false,
        assigned_job_no: '',
        payment_terms: initialTerms,
        original_document_id: '',
        revision_no: 0,
        attachment_urls: [],
        payment_method: 'Bank Transfer',
        payment_ref: '',
        zero_total: false,
        delivery_verification: {}
    };
};

export default function WorkflowEditor() {
    const { type, id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const searchParams = new URLSearchParams(location.search);
    const linkedJobId = searchParams.get('job_id');
    const sourceId = searchParams.get('source_id');

    const { profile, activeCompanyId } = useAuth();
    const canAdmin = ['admin', 'finance', 'superadmin'].includes(profile?.role);
    const isNew = id === 'new';

    // UI State
    const [loading, setLoading] = useState(!isNew);
    const [saving, setSaving] = useState(false);
    const [activeTab, setActiveTab] = useState('items'); // 'items' | 'other'
    const [modal, setModal] = useState({ isOpen: false, type: null });
    const [doLabelModal, setDoLabelModal] = useState({ isOpen: false, doc: null });
    const [duplicateCleanupModal, setDuplicateCleanupModal] = useState({ isOpen: false, groups: {} });
    const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
    const [duplicatingSuiteDocId, setDuplicatingSuiteDocId] = useState(null);
    const [copiedDocId, setCopiedDocId] = useState(null);
    const [jobMajorCategories, setJobMajorCategories] = useState([]);
    const getJobMajorOptions = () => {
        const dbNames = jobMajorCategories.map(c => c.name);
        const combined = new Set([...DEFAULT_JOB_MAJORS, ...dbNames]);
        return Array.from(combined);
    };
    const [whatsappShareModal, setWhatsappShareModal] = useState({ isOpen: false });
    const [emailPreview, setEmailPreview] = useState(null);
    const [creditNotePickerModal, setCreditNotePickerModal] = useState({ isOpen: false, invoices: [], jobNo: '' });
    const [calendarModal, setCalendarModal] = useState({ isOpen: false, title: '', date: '', description: '', location: '', activityType: '', jobNo: '' });
    
    const [smartUploadConfig, setSmartUploadConfig] = useState({
        isOpen: false,
        onSelect: null,
        documentType: 'workflow',
        accept: '*',
        activeFolderId: null,
        activeFolderName: 'Job Folder',
        initialTab: 'recent'
    });

    const openSmartUpload = (onSelect, accept = '*', folderId = null, folderName = 'Job Workspace', initialTab = 'recent') => {
        setSmartUploadConfig({
            isOpen: true,
            onSelect,
            documentType: 'workflow',
            accept,
            activeFolderId: folderId,
            activeFolderName: folderName,
            initialTab
        });
    };

    const handleTriggerSmartUpload = async (onSelect, accept = '*', subFolder = null, tab = 'recent') => {
        toast.info("Preparing folder structure on Google Drive...");
        const rootId = await ensureJobFolder();
        if (!rootId) {
            toast.error("Failed to establish Google Drive folder. Please log in first.");
            return;
        }

        let targetFolderId = rootId;
        const token = getStoredToken();

        if (subFolder) {
            try {
                targetFolderId = await getOrCreateFolder(token, subFolder, rootId);
                if (subFolder === 'Photos & Gallery') {
                    setGalleryFolderId(targetFolderId);
                } else if (subFolder === 'Explorer') {
                    setExplorerFolderId(targetFolderId);
                }
            } catch (err) {
                console.error(`Failed to get or create subfolder ${subFolder}:`, err);
            }
        }

        const jobNo = formData.assigned_job_no || formData.document_no || 'New Job';
        openSmartUpload(
            onSelect,
            accept,
            targetFolderId,
            `Job ${jobNo}${subFolder ? ' - ' + subFolder : ''}`,
            tab
        );
    };
    
    // Stale closure protection for async handlers (id changes after save)
    const currentIdRef = useRef(id);
    useEffect(() => {
        currentIdRef.current = id;
    }, [id]);

    // Concurrency control for Google Drive folder provisioning
    const activeProvisioningPromiseRef = useRef(null);
    const ensuredFolderIdRef = useRef(null);
    const isProvisioningFolderRef = useRef(false);


    const [poModal, setPoModal] = useState({ isOpen: false });
    const [poFile, setPoFile] = useState(null);
    const [lineItems, setLineItems] = useState([]);
    const [workflowDocs, setWorkflowDocs] = useState([]); // Documents in the same job suite
    const [linkedInvoiceDoc, setLinkedInvoiceDoc] = useState(null); // Reference / Parent Tax Invoice for Credit Notes
    const [suiteDocs, setSuiteDocs] = useState([]);          // For the Job Document Suite panel
    const [loadingSuiteDocs, setLoadingSuiteDocs] = useState(false);
    const [lastSavedTime, setLastSavedTime] = useState(null);
    const [autoSyncToCounterpart, setAutoSyncToCounterpart] = useState(true);
    const [showCreateDocMenu, setShowCreateDocMenu] = useState(false);
    const [openDropdownMenu, setOpenDropdownMenu] = useState(null); // 'suite' | 'print' | 'reverse' | 'goToJob' | null
    const [expenses, setExpenses] = useState([]);

    const [loadingExpenses, setLoadingExpenses] = useState(false);
    const [expenseModal, setExpenseModal] = useState({ isOpen: false, data: null });
    const [galleryFiles, setGalleryFiles] = useState([]);
    const [loadingGallery, setLoadingGallery] = useState(false);
    const [galleryUploadProgress, setGalleryUploadProgress] = useState(0);
    const [galleryUploadSuccess, setGalleryUploadSuccess] = useState(false);
    const [showOCRModal, setShowOCRModal] = useState(false);
    const [showDocumentParserModal, setShowDocumentParserModal] = useState(false);
    const [galleryFolderId, setGalleryFolderId] = useState(null);
    const [worksuiteFiles, setWorksuiteFiles] = useState([]);
    const [supportDocsFiles, setSupportDocsFiles] = useState([]);
    const [supplierBillsFiles, setSupplierBillsFiles] = useState([]);
    const [loadingDriveFiles, setLoadingDriveFiles] = useState(false);
    const [activeAttachmentTab, setActiveAttachmentTab] = useState('worksuite');
    const [qrModal, setQrModal] = useState({ isOpen: false, folderId: null, folderName: '' });
    const [isDraggingExplorer, setIsDraggingExplorer] = useState(false);
    const [isDraggingSigned, setIsDraggingSigned] = useState(false);

    const [linkedEnquiry, setLinkedEnquiry] = useState(null);
    const [customBillingPercent, setCustomBillingPercent] = useState('');

    // Payments State
    const [customerPayments, setCustomerPayments] = useState([]);
    const [supplierPayments, setSupplierPayments] = useState([]);
    const [loadingPayments, setLoadingPayments] = useState(false);
    const [paymentModal, setPaymentModal] = useState({ isOpen: false, type: null, data: null }); // type: 'customer' | 'supplier'
    const [jobExpenses, setJobExpenses] = useState([]);
    const [modalFields, setModalFields] = useState({
        invoice_no: '',
        payment_date: '',
        amount: '',
        gst_amount: '',
        supplier_id: '',
        status: 'Open',
        payment_term: ''
    });
    const [signedProofs, setSignedProofs] = useState([]);
    const [loadingSignedProofs, setLoadingSignedProofs] = useState(false);
    const [deliveryProofs, setDeliveryProofs] = useState([]);
    const [loadingDeliveryProofs, setLoadingDeliveryProofs] = useState(false);
    const [partnerInvoices, setPartnerInvoices] = useState([]);

    useEffect(() => {
        if (paymentModal.isOpen) {
            if (paymentModal.data) {
                setModalFields({
                    invoice_no: paymentModal.data.invoice_no || '',
                    payment_date: paymentModal.data.payment_date || new Date().toISOString().split('T')[0],
                    amount: paymentModal.data.amount || '',
                    gst_amount: paymentModal.data.gst_amount || '',
                    supplier_id: paymentModal.data.supplier_id || '',
                    status: paymentModal.data.status || 'Open',
                    payment_term: paymentModal.data.payment_term || ''
                });
            } else {
                setModalFields({
                    invoice_no: '',
                    payment_date: new Date().toISOString().split('T')[0],
                    amount: '',
                    gst_amount: '',
                    supplier_id: '',
                    status: 'Open',
                    payment_term: ''
                });
            }
        }
    }, [paymentModal.isOpen, paymentModal.data]);

    // Explorer State
    const [explorerFiles, setExplorerFiles] = useState([]);
    const [loadingExplorer, setLoadingExplorer] = useState(false);
    const [authStatus, setAuthStatus] = useState('checking'); // 'checking' | 'connected' | 'expired' | 'disconnected'
    const [explorerFolderId, setExplorerFolderId] = useState(null);
    const [worksuiteFolderId, setWorksuiteFolderId] = useState(null);
    const [supportDocsFolderId, setSupportDocsFolderId] = useState(null);
    const [supplierBillsFolderId, setSupplierBillsFolderId] = useState(null);
    const [explorerPath, setExplorerPath] = useState([]); // Array of {id, name} for breadcrumbs
    const [explorerError, setExplorerError] = useState(null);
    const [uploadingExplorer, setUploadingExplorer] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [paymentQuarter, setPaymentQuarter] = useState('All'); // 'All' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
    const [isOCRLoading, setIsOCRLoading] = useState(false);
    const [discountType, setDiscountType] = useState('percent'); // 'percent' | 'lumpsum'

    const [settings, setSettings] = useState(null);
    const [showSignature, setShowSignature] = useState(true);
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [paymentPrefill, setPaymentPrefill] = useState(null);
    const [logoBase64, setLogoBase64] = useState('');
    const [signatureBase64, setSignatureBase64] = useState('');
    const [paynowBase64, setPaynowBase64] = useState('');
    const printRef = useRef();

    // Smooth scroll and highlight helper for summary cards
    const scrollToSection = (sectionId, tabToActivate = 'items') => {
        if (tabToActivate && activeTab !== tabToActivate) {
            setActiveTab(tabToActivate);
        }
        setTimeout(() => {
            const el = document.getElementById(sectionId);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                const prevOutline = el.style.outline;
                const prevTransition = el.style.transition;
                el.style.transition = 'all 0.4s ease';
                el.style.outline = '3px solid #6366f1';
                el.style.outlineOffset = '6px';
                el.style.borderRadius = '16px';
                setTimeout(() => {
                    el.style.outline = prevOutline || 'none';
                    el.style.outlineOffset = '0px';
                    el.style.transition = prevTransition || '';
                }, 2000);
            }
        }, 120);
    };

    // Open General Celron Jobs Folder in Google Drive
    const handleOpenRootDrive = () => {
        let celronRootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
        if (!celronRootId) {
            toast.error('Google Drive Root Folder ID is not configured in Settings.');
            return;
        }
        if (celronRootId.includes('drive.google.com')) {
            window.open(celronRootId, '_blank');
        } else {
            window.open(`https://drive.google.com/drive/folders/${celronRootId}`, '_blank');
        }
    };

    // Open Specific Job Google Drive Folder
    const handleOpenJobDrive = async () => {
        let folderId = formData.drive_folder_id || formData.gdrive_folder_id || explorerFolderId;
        if (!folderId) {
            const loadToast = toast.loading('Provisioning/retrieving Google Drive folder...');
            try {
                folderId = await ensureJobFolder();
                if (folderId) {
                    setFormData(prev => ({ ...prev, drive_folder_id: folderId }));
                    await supabase.from('workflow_documents').update({ drive_folder_id: folderId }).eq('id', id);
                    toast.dismiss(loadToast);
                    toast.success('Folder created successfully!');
                } else {
                    toast.dismiss(loadToast);
                    toast.error('Could not create or retrieve the folder.');
                    return;
                }
            } catch (err) {
                toast.dismiss(loadToast);
                toast.error('Failed to create folder: ' + err.message);
                return;
            }
        }
        if (folderId) {
            window.open(`https://drive.google.com/drive/folders/${folderId}`, '_blank');
        } else {
            toast.error('No Google Drive folder linked for this Job.');
        }
    };

    // Manual upload current PDF to Google Drive Worksuite folder
    const handleManualUploadPDFToDrive = async () => {
        if (!formData.id) {
            toast.error('Please save the document first before uploading to Google Drive.');
            return;
        }
        setSaving(true);
        const toastId = toast.loading('Generating and uploading PDF to Google Drive...');
        try {
            const token = getStoredToken();
            if (!token) {
                toast.error('Google Drive connection required. Please connect via Corporate Vault > Connect Google.', { id: toastId });
                setSaving(false);
                return;
            }

            const rootId = await ensureJobFolder();
            if (!rootId) {
                toast.error('Failed to resolve or create Google Drive Job folder.', { id: toastId });
                setSaving(false);
                return;
            }

            const worksuiteFolderId = await getOrCreateFolder(token, 'Worksuite', rootId);
            const wFiles = await listFolderContent(token, worksuiteFolderId);

            let maxVer = 0;
            const prefixStr = `${formData.document_no}_Amendment_v`;
            if (Array.isArray(wFiles)) {
                wFiles.forEach(f => {
                    if (f.name && f.name.startsWith(prefixStr) && f.name.endsWith('.pdf')) {
                        const verPart = f.name.substring(prefixStr.length).replace('.pdf', '');
                        const verNum = parseInt(verPart, 10);
                        if (!isNaN(verNum) && verNum > maxVer) {
                            maxVer = verNum;
                        }
                    }
                });
            }
            const nextVer = maxVer + 1;
            const filename = `${formData.document_no}_Amendment_v${nextVer}.pdf`;

            const pdfBlob = await generateSleekPDF({
                ...formData,
                items: lineItems,
                partners: partners.find(p => p.id === formData.partner_id),
                vessels: vessels.find(v => v.id === formData.vessel_id),
                work_locations: workLocations.find(wl => wl.id === formData.work_location_id),
                contacts: contacts.find(c => c.id === formData.contact_id)
            }, settings, 'blob');

            const uploadResult = await uploadFileToDrive(
                token,
                new File([pdfBlob], filename, { type: 'application/pdf' }),
                { folderId: worksuiteFolderId }
            );

            if (!uploadResult?.id) {
                throw new Error('Failed to upload file to Google Drive');
            }

            const driveUrl = `https://drive.google.com/file/d/${uploadResult.id}/view`;

            // Append the Drive URL to the document's attachment_urls
            const existingUrls = Array.isArray(formData.attachment_urls) ? formData.attachment_urls : [];
            const { error: dbErr } = await supabase
                .from('workflow_documents')
                .update({ attachment_urls: [...existingUrls, driveUrl] })
                .eq('id', formData.id);

            if (dbErr) throw dbErr;

            // Update local state
            setFormData(prev => ({ ...prev, attachment_urls: [...existingUrls, driveUrl] }));

            // Refresh the drive attachments so they show up immediately
            fetchDriveAttachments();

            toast.success(`Successfully saved PDF to Google Drive: ${filename}`, { id: toastId });
        } catch (err) {
            console.error('Manual GDrive upload failed:', err);
            toast.error(`Failed to save PDF to Google Drive: ${err.message}`, { id: toastId });
        } finally {
            setSaving(false);
        }
    };

    // Inline Contact Editing States
    const [editingContact, setEditingContact] = useState(null);
    const [isAddingContact, setIsAddingContact] = useState(false);
    const [contactFormName, setContactFormName] = useState('');
    const [contactFormEmail, setContactFormEmail] = useState('');
    const [isSavingContact, setIsSavingContact] = useState(false);

    const handleSaveInlineContact = async (e) => {
        if (e) e.preventDefault();
        if (!contactFormName.trim() || !contactFormEmail.trim()) {
            alert('Please enter both Name and Email.');
            return;
        }
        
        setIsSavingContact(true);
        try {
            const { saveContact } = await import('../../lib/store');
            const contactData = {
                name: contactFormName.trim(),
                email: contactFormEmail.trim(),
                partnerId: formData.partner_id,
                company_id: profile.company_id
            };
            
            if (editingContact) {
                contactData.id = editingContact.id;
            }
            
            await saveContact(contactData);
            
            // Reload contacts list
            await fetchMasterData();
            
            // Reset state
            setEditingContact(null);
            setIsAddingContact(false);
            setContactFormName('');
            setContactFormEmail('');
        } catch (err) {
            console.error('Failed to save contact:', err);
            alert('Failed to save contact: ' + (err.message || err));
        } finally {
            setIsSavingContact(false);
        }
    };

    const getSuggestedEmails = () => {
        const selectedPartner = partners.find(p => p.id === formData.partner_id);
        const suggestions = [];
        
        if (selectedPartner) {
            if (selectedPartner.email1) {
                suggestions.push({ 
                    name: selectedPartner.name, 
                    email: selectedPartner.email1, 
                    type: 'HQ' 
                });
            }
            
            // Filter from global contacts state (which is reactive and updates instantly when we add/edit contacts!)
            const companyContacts = contacts.filter(c => {
                if (c.partnerId === formData.partner_id) return true;
                if (selectedPartner?.name) {
                    const contactPartner = partners.find(p => p.id === c.partnerId);
                    return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === selectedPartner.name.trim().toLowerCase();
                }
                return false;
            });
            companyContacts.forEach(contact => {
                if (contact.email) {
                    suggestions.push({ 
                        id: contact.id,
                        name: contact.name, 
                        email: contact.email, 
                        type: 'Contact' 
                    });
                }
            });
        }
        
        const officeEmail = isAnithaType ? 'accounts@celron.net' : (settings?.email || 'sales@celron.net');
        suggestions.push({ name: 'Our Office', email: officeEmail, type: 'Internal' });
        if (isAnithaType) {
            suggestions.push({ name: 'Director Review', email: 'director@celron.net', type: 'Internal' });
        }
        
        return suggestions;
    };

    const addEmailToField = (field, email) => {
        if (field === 'to') {
            setEmailPreview(prev => ({ ...prev, to: email }));
        } else if (field === 'cc') {
            const currentCc = emailPreview.cc ? emailPreview.cc.trim() : '';
            if (!currentCc) {
                setEmailPreview(prev => ({ ...prev, cc: email }));
            } else if (!currentCc.includes(email)) {
                setEmailPreview(prev => ({ ...prev, cc: `${currentCc}; ${email}` }));
            }
        }
    };

    const [showFloatModal, setShowFloatModal] = useState(false);
    const [selectedSuppliers, setSelectedSuppliers] = useState([]);
    const [floatingProcess, setFloatingProcess] = useState({
        isActive: false,
        suppliers: [],
        currentIndex: 0
    });
    const [isFetchingRate, setIsFetchingRate] = useState(false);
    
    useEffect(() => {
        const queryParams = new URLSearchParams(location.search);
        const tab = queryParams.get('tab');
        if (tab) {
            let active = tab;
            if (tab === 'po') active = 'other';
            if (['items', 'other', 'workflow', 'costing', 'payments', 'gallery', 'explorer'].includes(active)) {
                setActiveTab(active);
            }
        }
    }, [location.search]);

    const toBase64 = url => fetch(url, { mode: 'cors' })
        .then(response => response.blob())
        .then(blob => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        }));

    // Master Data
    const [partners, setPartners] = useState([]);
    const [contacts, setContacts] = useState([]);

    // Image 2 Standardized Email Header States
    const [companySearch, setCompanySearch] = useState('');
    const [showCompanyDropdown, setShowCompanyDropdown] = useState(false);
    const [officeSearch, setOfficeSearch] = useState('');
    const [showOfficeDropdown, setShowOfficeDropdown] = useState(false);

    const [customVisibleContacts, setCustomVisibleContacts] = useState([]);
    const [customOfficeContacts, setCustomOfficeContacts] = useState([]);

    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [modalContactType, setModalContactType] = useState('customer'); // 'customer' or 'office'
    const [modalEditingContact, setModalEditingContact] = useState(null);
    const [modalName, setModalName] = useState('');
    const [modalEmail, setModalEmail] = useState('');
    const [modalPost, setModalPost] = useState('');
    const [modalHandphone, setModalHandphone] = useState('');
    const [modalDepartment, setModalDepartment] = useState('');
    const [isSavingContactModal, setIsSavingContactModal] = useState(false);

    const toggleEmailInField = (field, email) => {
        if (!email) return;
        setEmailPreview(prev => {
            if (!prev) return prev;
            const current = prev[field] || '';
            let emails = current.split(';').map(e => e.trim()).filter(Boolean);
            const lowerEmail = email.trim().toLowerCase();
            const matched = emails.find(e => e.toLowerCase() === lowerEmail);

            if (matched) {
                emails = emails.filter(e => e.toLowerCase() !== lowerEmail);
            } else {
                emails.push(email);
            }
            return { ...prev, [field]: emails.join('; ') };
        });
    };

    const getCustomerContacts = () => {
        const partner = partners.find(p => p.id === formData.partner_id);
        const direct = partner ? contacts.filter(c => {
            if (c.partnerId === partner.id) return true;
            return partner.name && (() => {
                const contactPartner = partners.find(p => p.id === c.partnerId);
                return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === partner.name.trim().toLowerCase();
            })();
        }) : [];
        const combined = [...direct];
        customVisibleContacts.forEach(c => {
            if (c.email && !combined.find(x => x.email && x.email.toLowerCase() === c.email.toLowerCase())) {
                combined.push(c);
            }
        });
        return combined;
    };

    const getOfficeContacts = () => {
        const defaults = [
            { name: 'Our Office', email: 'accounts@celron.net' }
        ];

        const celronContact = contacts.find(c => {
            const emailLower = (c.email || '').toLowerCase();
            return emailLower.endsWith('@celron.net') || emailLower.endsWith('@celron.com');
        });
        const celronPartnerId = celronContact?.partnerId || 'ae0c632b-d56b-425b-9773-79aa3fa33bd0';

        const isCelronContact = (c) => {
            if (!c.email) return false;
            const emailLower = c.email.toLowerCase();
            const nameLower = (c.name || '').toLowerCase();
            
            const isCelronEmail = emailLower.endsWith('@celron.net') || 
                                  emailLower.endsWith('@celron.com') ||
                                  emailLower.includes('celron');
                                  
            const isCelronPartner = c.partnerId === celronPartnerId;
            const isCelronName = nameLower.includes('celron') || nameLower.includes('cel-ron');
            
            return isCelronEmail || isCelronPartner || isCelronName;
        };

        const staffContacts = contacts.filter(c => isCelronContact(c));

        const combined = [...defaults];
        staffContacts.forEach(c => {
            if (c.email && !combined.find(x => x.email && x.email.toLowerCase() === c.email.toLowerCase())) {
                combined.push({ id: c.id, name: c.name, email: c.email });
            }
        });
        customOfficeContacts.forEach(c => {
            if (c.email && !combined.find(x => x.email && x.email.toLowerCase() === c.email.toLowerCase())) {
                combined.push(c);
            }
        });
        return combined;
    };

    const getCompanyDropdownOptions = () => {
        const query = companySearch.trim().toLowerCase();
        if (!query) {
            const currentEmails = getCustomerContacts().map(c => (c.email || '').toLowerCase()).filter(Boolean);
            return contacts.filter(c => c.partnerId && c.email && !currentEmails.includes(c.email.toLowerCase()));
        }
        return contacts.filter(c => 
            c.email && 
            (c.name?.toLowerCase().includes(query) || c.email?.toLowerCase().includes(query))
        );
    };

    const getOfficeDropdownOptions = () => {
        const query = officeSearch.trim().toLowerCase();
        const currentEmails = getOfficeContacts().map(c => (c.email || '').toLowerCase()).filter(Boolean);

        const celronContact = contacts.find(c => {
            const emailLower = (c.email || '').toLowerCase();
            return emailLower.endsWith('@celron.net') || emailLower.endsWith('@celron.com');
        });
        const celronPartnerId = celronContact?.partnerId || 'ae0c632b-d56b-425b-9773-79aa3fa33bd0';

        const isCelronContact = (c) => {
            if (!c.email) return false;
            const emailLower = c.email.toLowerCase();
            const nameLower = (c.name || '').toLowerCase();
            
            const isCelronEmail = emailLower.endsWith('@celron.net') || 
                                  emailLower.endsWith('@celron.com') ||
                                  emailLower.includes('celron');
                                  
            const isCelronPartner = c.partnerId === celronPartnerId;
            const isCelronName = nameLower.includes('celron') || nameLower.includes('cel-ron');
            
            return isCelronEmail || isCelronPartner || isCelronName;
        };

        const celronStaff = contacts.filter(c => isCelronContact(c) && !currentEmails.includes(c.email.toLowerCase()));

        if (!query) {
            return celronStaff;
        }
        return celronStaff.filter(c => 
            c.name?.toLowerCase().includes(query) || c.email?.toLowerCase().includes(query)
        );
    };

    const handleSaveModalContact = async (e) => {
        if (e) e.preventDefault();
        if (!modalName.trim() || !modalEmail.trim()) {
            alert('Please enter both Name and Email.');
            return;
        }

        setIsSavingContactModal(true);
        try {
            const { saveContact } = await import('../../lib/store');
            const partner = partners.find(p => p.id === formData.partner_id);
            const contactData = {
                name: modalName.trim(),
                email: modalEmail.trim(),
                post: modalPost.trim(),
                handphone: modalHandphone.trim(),
                department: modalDepartment,
                partnerId: modalContactType === 'customer' ? partner?.id : null,
                company_id: partner?.company_id || profile?.company_id || null
            };

            if (modalEditingContact) {
                contactData.id = modalEditingContact.id;
            }

            const saved = await saveContact(contactData);

            // Reload database contacts list
            const allContacts = await getContacts(profile);
            if (allContacts) {
                setContacts(allContacts);
            }

            // Instantly display and active-toggle the newly created contact card
            if (modalContactType === 'customer') {
                if (saved) {
                    setCustomVisibleContacts(prev => [...prev, saved]);
                    toggleEmailInField('to', saved.email);
                }
            } else {
                if (saved) {
                    setCustomOfficeContacts(prev => [...prev, saved]);
                    toggleEmailInField('cc', saved.email);
                }
            }

            // Close modal & reset fields
            setIsAddModalOpen(false);
            setModalEditingContact(null);
            setModalName('');
            setModalEmail('');
            setModalPost('');
            setModalHandphone('');
            setModalDepartment('');
        } catch (err) {
            console.error('Failed to save contact:', err);
            alert('Failed to save contact: ' + (err.message || err));
        } finally {
            setIsSavingContactModal(false);
        }
    };
    const [vessels, setVessels] = useState([]);
    const [workLocations, setWorkLocations] = useState([]);
    const [catalog, setCatalog] = useState([]);
    const [staff, setStaff] = useState([]);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [showCatalogDropdown, setShowCatalogDropdown] = useState(false);
    const [activeSuggestRow, setActiveSuggestRow] = useState(null);
    const [highlightedSuggestIndex, setHighlightedSuggestIndex] = useState(0);
    const [originalJobNo, setOriginalJobNo] = useState('');
    const [attachmentUploadProgress, setAttachmentUploadProgress] = useState(null); // { fileName, percent }
    const [modalItemIndex, setModalItemIndex] = useState(null);
    const [modalItemDetails, setModalItemDetails] = useState('');
    const [showDetailsModal, setShowDetailsModal] = useState(false);

    // Close line item autocomplete dropdown and header dropdown menus when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (activeSuggestRow !== null) {
                const isInside = e.target.closest('.catalog-suggest-box') || e.target.closest('.catalog-suggest-input');
                if (!isInside) {
                    setActiveSuggestRow(null);
                }
            }
            if (openDropdownMenu !== null) {
                const isInsideDropdown = e.target.closest('.dropdown');
                if (!isInsideDropdown) {
                    setOpenDropdownMenu(null);
                }
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [activeSuggestRow, openDropdownMenu]);



    // Default Dates
    const defaultIssue = new Date();
    const defaultExpiry = new Date();
    defaultExpiry.setDate(defaultExpiry.getDate() + 30);

    // Form Data
    const [formData, setFormData] = useState(() => {
        const docType = resolveDocType(type);
        return buildInitialFormData(docType, profile, defaultIssue, defaultExpiry);
    });

    const isAnithaType = ['Tax Invoice', 'Credit Note', 'Purchase Order', 'Delivery Order', 'Proforma Invoice', 'Packing List', 'Statement Of Account', 'Order Acknowledgment'].includes(formData.document_type);

    const isZeroTotal = Boolean(
        formData?.zero_total ||
        formData?.is_zero_total ||
        formData?.delivery_verification?.zero_total ||
        formData?.delivery_verification?.is_zero_total
    );

    const pairedCounterpart = React.useMemo(() => {
        if (!formData || !Array.isArray(suiteDocs) || suiteDocs.length === 0) return null;
        if (formData.document_type === 'Tax Invoice') {
            return suiteDocs.find(d => d.document_type === 'Delivery Order' && d.id !== id);
        }
        if (formData.document_type === 'Delivery Order') {
            return suiteDocs.find(d => d.document_type === 'Tax Invoice' && d.id !== id);
        }
        return null;
    }, [formData?.document_type, suiteDocs, id]);

    const handleToggleZeroTotal = (checked) => {
        setFormData(prev => ({
            ...prev,
            zero_total: checked,
            is_zero_total: checked,
            delivery_verification: {
                ...(prev.delivery_verification || {}),
                zero_total: checked,
                is_zero_total: checked
            }
        }));
    };

    useEffect(() => {
        // Reset Google Drive provisioning refs when the document ID or job number changes
        activeProvisioningPromiseRef.current = null;
        ensuredFolderIdRef.current = null;
        isProvisioningFolderRef.current = false;
    }, [id, formData?.assigned_job_no]);

    useEffect(() => {
        fetchMasterData();
        if (!isNew) {
            fetchDocument();
        } else {
            initNewDocument();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id, type, location.search]);

    useEffect(() => {
        if (formData.partner_id && formData.document_type === 'Payment Received') {
            fetchPartnerInvoices();
        }
    }, [formData.partner_id, formData.document_type]);

    const fetchPartnerInvoices = async () => {
        const { data } = await getWorkflowDocuments(profile.company_id, ['Tax Invoice', 'Proforma Invoice']);
        if (data) {
            setPartnerInvoices(data.filter(d => d.partner_id === formData.partner_id));
        }
    };

    const fetchMasterData = async () => {
        try {
            const [pRes, vRes, wlRes, cRes, sRes, allContacts, jmRes] = await Promise.allSettled([
                getPartners(profile).then(res => (res && res.length > 0 ? res : getPartners())),
                supabase.from('vessels').select('*').order('vessel_name'),
                supabase.from('work_locations').select('*').order('location_name'),
                getAllCatalogItemsForExport(),
                getDocumentSettings(profile?.company_id),
                getContacts(profile).then(res => (res && res.length > 0 ? res : getContacts())),
                getJobMajorCategories(profile?.company_id).catch(() => [])
            ]);

            const pData = pRes.status === 'fulfilled' ? pRes.value : [];
            const vData = vRes.status === 'fulfilled' && vRes.value?.data ? vRes.value.data : [];
            const wlData = wlRes.status === 'fulfilled' && wlRes.value?.data ? wlRes.value.data : [];
            const cData = cRes.status === 'fulfilled' && cRes.value?.data ? cRes.value.data : [];
            const sData = sRes.status === 'fulfilled' ? sRes.value : null;
            const contactsData = allContacts.status === 'fulfilled' ? allContacts.value : [];
            const jmData = jmRes.status === 'fulfilled' ? jmRes.value : [];

            if (pData && pData.length > 0) {
                setPartners(prev => {
                    const map = new Map(prev.map(p => [p.id, p]));
                    pData.forEach(p => map.set(p.id, p));
                    return Array.from(map.values());
                });
            }
            if (vData && vData.length > 0) setVessels(vData);
            if (wlData && wlData.length > 0) setWorkLocations(wlData);
            if (cData && cData.length > 0) setCatalog(cData);
            if (sData) {
                setSettings(sData);
                if (sData.logo_url) toBase64(sData.logo_url).then(setLogoBase64).catch(console.error);
                if (sData.signature_url) toBase64(sData.signature_url).then(setSignatureBase64).catch(console.error);
                if (sData.paynow_url) toBase64(sData.paynow_url).then(setPaynowBase64).catch(console.error);
            }
            if (contactsData && contactsData.length > 0) {
                setContacts(prev => {
                    const map = new Map(prev.map(c => [c.id, c]));
                    contactsData.forEach(c => map.set(c.id, c));
                    return Array.from(map.values());
                });
            }
            if (jmData) setJobMajorCategories(jmData);

            try {
                const { data: staffData } = await supabase.from('staff').select('*').order('full_name');
                if (staffData) setStaff(staffData);
            } catch (staffErr) {
                console.warn('Could not load staff:', staffErr);
            }
        } catch (err) {
            console.error('Error in fetchMasterData:', err);
        }
    };

    // Re-trigger master data when auth profile hydrates
    useEffect(() => {
        if (profile?.company_id || profile?.role) {
            fetchMasterData();
        }
    }, [profile?.company_id, profile?.role]);

    // Automatically fetch contacts for the selected partner so dropdown is always populated
    useEffect(() => {
        if (formData.partner_id) {
            getContactsByPartner(formData.partner_id).then(partnerContacts => {
                if (partnerContacts && partnerContacts.length > 0) {
                    setContacts(prev => {
                        const map = new Map(prev.map(c => [c.id, c]));
                        partnerContacts.forEach(c => map.set(c.id, c));
                        return Array.from(map.values());
                    });
                }
            }).catch(console.warn);
        }
    }, [formData.partner_id]);

    // Real-time synchronization for Partner / Contact additions & edits made in new window
    useEffect(() => {
        let channel = null;
        try {
            channel = new BroadcastChannel('celron_partner_sync');
            channel.onmessage = async (event) => {
                const data = event.data;
                if (!data) return;
                
                const [pRes, allContacts] = await Promise.all([
                    getPartners(profile),
                    getContacts(profile)
                ]);
                if (pRes) setPartners(pRes);
                if (allContacts) setContacts(allContacts);

                if (data.type === 'CELRON_PARTNER_SAVED' && data.partnerId) {
                    setFormData(prev => ({
                        ...prev,
                        partner_id: data.partnerId,
                        contact_id: data.contactId || prev.contact_id
                    }));
                    toast.success('Partner details synchronized with Workflow!');
                } else if (data.type === 'CELRON_CONTACT_SAVED' && data.contactId) {
                    setFormData(prev => ({
                        ...prev,
                        partner_id: data.partnerId || prev.partner_id,
                        contact_id: data.contactId
                    }));
                    toast.success('Contact Person synchronized with Workflow!');
                }
            };
        } catch (err) {
            console.warn('BroadcastChannel not available:', err);
        }

        const handleWindowMessage = async (e) => {
            if (e.data && (e.data.type === 'CELRON_PARTNER_SAVED' || e.data.type === 'CELRON_CONTACT_SAVED')) {
                const data = e.data;
                const [pRes, allContacts] = await Promise.all([
                    getPartners(profile),
                    getContacts(profile)
                ]);
                if (pRes) setPartners(pRes);
                if (allContacts) setContacts(allContacts);

                if (data.type === 'CELRON_PARTNER_SAVED' && data.partnerId) {
                    setFormData(prev => ({
                        ...prev,
                        partner_id: data.partnerId,
                        contact_id: data.contactId || prev.contact_id
                    }));
                    toast.success('Partner details synchronized with Workflow!');
                } else if (data.type === 'CELRON_CONTACT_SAVED' && data.contactId) {
                    setFormData(prev => ({
                        ...prev,
                        partner_id: data.partnerId || prev.partner_id,
                        contact_id: data.contactId
                    }));
                    toast.success('Contact Person synchronized with Workflow!');
                }
            }
        };
        window.addEventListener('message', handleWindowMessage);

        const handleFocus = () => {
            fetchMasterData();
        };
        window.addEventListener('focus', handleFocus);

        return () => {
            if (channel) channel.close();
            window.removeEventListener('message', handleWindowMessage);
            window.removeEventListener('focus', handleFocus);
        };
    }, [profile]);

    const fetchJobMajorCategoriesList = async () => {
        try {
            const data = await getJobMajorCategories(profile?.company_id);
            if (data) setJobMajorCategories(data);
        } catch (err) {
            console.error('Error fetching categories:', err);
        }
    };

    const checkGoogleAuth = async () => {
        const token = getStoredToken();
        if (!token) {
            setAuthStatus('disconnected');
            return false;
        }
        try {
            const isValid = await validateToken(token);
            if (!isValid) {
                setAuthStatus('expired');
                return false;
            }
            setAuthStatus('connected');
            return true;
        } catch (err) {
            console.error('Drive auth check error:', err);
            setAuthStatus('disconnected');
            return false;
        }
    };

    // Keep Google Drive status live and synchronized with floating hub & local storage
    useEffect(() => {
        checkGoogleAuth();
        const interval = setInterval(checkGoogleAuth, 30000);
        const handleFocus = () => checkGoogleAuth();
        const handleStorage = () => checkGoogleAuth();

        window.addEventListener('focus', handleFocus);
        window.addEventListener('storage', handleStorage);

        return () => {
            clearInterval(interval);
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('storage', handleStorage);
        };
    }, []);

    const handleExplorerReconnect = () => {
        connectGoogleAPI(`job_${id}`);
    };

    const getExplorerFileIcon = (mimeType) => {
        if (mimeType === 'application/vnd.google-apps.folder' || mimeType?.includes('folder')) {
            return <Folder size={24} color="#f59e0b" fill="#f59e0b" fillOpacity={0.15} />;
        }
        if (mimeType?.startsWith('image/')) {
            return <Image size={24} color="#ec4899" />;
        }
        if (mimeType?.includes('pdf')) {
            return <FileText size={24} color="#ef4444" />;
        }
        if (mimeType?.includes('spreadsheet') || mimeType?.includes('excel') || mimeType?.includes('csv')) {
            return <FileText size={24} color="#10b981" />;
        }
        return <FileIcon size={24} color="#64748b" />;
    };

    const fetchExplorerFiles = async (folderId = null, forceRoot = false) => {
        const targetId = folderId || explorerFolderId;
        if (!targetId) return;

        setLoadingExplorer(true);
        setExplorerError(null);
        try {
            const token = getStoredToken();
            let files = await listFolderContent(token, targetId);

            // Filter logic: Only show 8 major SOP folders at the root level
            const isAtRoot = forceRoot || explorerPath.length <= 1;

            if (isAtRoot && targetId) {
                const sopFolders = [
                    '1. Enquiries & Quotations',
                    '2. Supplier Bids & POs',
                    '3. Operations & Logistics',
                    '4. Finance & Invoices',
                    '5. Expenses & Payments',
                    '6. Job Gallery & Photos',
                    '7. Correspondence & Admin',
                    '8. Technical Documents',
                    'Photos & Gallery',
                    'Worksuite',
                    'SupplierBills&Expenses',
                    'SupportDocs'
                ];
                // Strict filter: only these folders, or non-folder files
                const seenFolders = new Set();
                files = files.filter(f => {
                    const isFolder = f.mimeType === 'application/vnd.google-apps.folder';
                    if (isFolder) {
                        const name = f.name.trim();
                        if (sopFolders.includes(name)) {
                            if (seenFolders.has(name)) return false; // Deduplicate
                            seenFolders.add(name);
                            return true;
                        }
                        return false; // Hide other folders
                    }
                    return true; // Show all files
                });
            }
            setExplorerFiles(files);
        } catch (err) {
            console.error('Error fetching explorer files:', err);
            setExplorerError('Failed to load files from Google Drive.');
        } finally {
            setLoadingExplorer(false);
        }
    };

    const getProjectFolderName = () => {
        const jobNo = (formData.is_job || formData.document_type === 'Job' || formData.assigned_job_no)
            ? (formData.assigned_job_no || formData.document_no)
            : (formData.document_no || formData.assigned_job_no || formData.enquiry_no || 'Document Folder');
        const p = partners.find(part => part.id === formData.partner_id)?.name || 'Walk-in';
        const v = vessels.find(ves => ves.id === formData.vessel_id)?.vessel_name || '';
        const l = workLocations.find(wl => wl.id === formData.work_location_id)?.location_name || '';
        const suffix = v || l || '';
        const folderTitle = suffix ? `${jobNo} - ${p} - ${suffix}` : `${jobNo} - ${p}`;
        return folderTitle.replace(/[/\\?%*:|"<>]/g, '-');
    };

    const ensureJobFolder = async () => {
        const docNo = formData.assigned_job_no || formData.document_no || formData.enquiry_no;
        if (!docNo) return null;
        if (explorerFolderId) return explorerFolderId;
        if (ensuredFolderIdRef.current) return ensuredFolderIdRef.current;

        // If there's an active provisioning promise running, return/await it
        if (activeProvisioningPromiseRef.current) {
            return activeProvisioningPromiseRef.current;
        }

        // Create the provisioning promise
        const provisioningPromise = (async () => {
            setLoadingExplorer(true);
            try {
                const token = getStoredToken();
                const year = new Date(formData.issue_date || new Date()).getFullYear().toString();
                const projName = getProjectFolderName();
                const folderId = await provisionFullProjectStructure(
                    token, 
                    settings?.gdrive_celron_root_id || settings?.google_drive_folder_id, 
                    year, 
                    projName
                );

                // Auto-consolidate linked Enquiry folder under this new Job folder
                if (formData.enquiry_id) {
                    try {
                        const { data: enqData } = await supabase
                            .from('customer_enquiries')
                            .select('id, enquiry_no, gdrive_folder_id')
                            .eq('id', formData.enquiry_id)
                            .maybeSingle();
                        
                        if (enqData && enqData.gdrive_folder_id) {
                            console.log(`[Consolidation] Moving Enquiry folder ${enqData.enquiry_no} (${enqData.gdrive_folder_id}) into Job folder (${folderId})...`);
                            await moveFolder(token, enqData.gdrive_folder_id, folderId);
                            console.log(`[Consolidation] Successfully moved Enquiry folder!`);
                        }
                    } catch (moveErr) {
                        console.warn('[Consolidation] Failed to move linked enquiry folder:', moveErr.message);
                    }
                }

                // Auto-link all suite documents (Quotation, Purchase Orders, etc.) under the same job number
                if (formData.enquiry_id && formData.assigned_job_no) {
                    try {
                        console.log(`[Consolidation] Linking all documents for enquiry ${formData.enquiry_id} to job ${formData.assigned_job_no}...`);
                        const { error: linkErr } = await supabase
                            .from('workflow_documents')
                            .update({ assigned_job_no: formData.assigned_job_no })
                            .eq('enquiry_id', formData.enquiry_id);
                        
                        if (linkErr) throw linkErr;
                        console.log('[Consolidation] Database records linked successfully!');
                    } catch (linkErr) {
                        console.warn('[Consolidation] Failed to auto-link database documents:', linkErr.message);
                    }
                }

                ensuredFolderIdRef.current = folderId;
                setExplorerFolderId(folderId);
                setExplorerPath([{ id: folderId, name: projName }]);
                return folderId;
            } catch (err) {
                console.error('Error ensuring project folder:', err);
                setExplorerError('Failed to connect to Google Drive project folder.');
                return null;
            } finally {
                setLoadingExplorer(false);
                activeProvisioningPromiseRef.current = null;
            }
        })();

        activeProvisioningPromiseRef.current = provisioningPromise;
        return provisioningPromise;
    };

    useEffect(() => {
        if (activeTab === 'explorer') {
            const run = async () => {
                const isAuthed = await checkGoogleAuth();
                if (isAuthed) {
                    const folderId = await ensureJobFolder();
                    if (folderId) fetchExplorerFiles(folderId);
                    else if (explorerFolderId) fetchExplorerFiles();
                }
            };
            run();
        } else if (activeTab === 'costing' && !isNew) {
            fetchExpenses();
        } else if (activeTab === 'gallery' && !isNew) {
            fetchGallery();
        } else if (activeTab === 'payments' && !isNew) {
            fetchPayments();
        } else if (activeTab === 'delivery_proof' && !isNew) {
            fetchSignedProofs();
            fetchDeliveryProofs();
        }
    }, [activeTab, formData.assigned_job_no]);

    useEffect(() => {
        if (qrModal.isOpen && qrModal.folderName === 'Photos & Gallery' && !galleryFolderId) {
            fetchGallery();
        }
    }, [qrModal.isOpen, qrModal.folderName, galleryFolderId]);

    useEffect(() => {
        if (qrModal.isOpen && qrModal.folderName === 'Photos & Gallery' && galleryFolderId && !qrModal.folderId) {
            setQrModal(prev => ({ ...prev, folderId: galleryFolderId }));
        }
    }, [qrModal.isOpen, qrModal.folderName, galleryFolderId, qrModal.folderId]);

    // Auto-fetch suite docs for the bottom "Job Document Suite" panel
    useEffect(() => {
        const jobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
        if (jobNo && profile?.company_id && !isNew) {
            fetchSuiteDocsPanel(jobNo);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formData.assigned_job_no, formData.document_no, formData.document_type, isNew]);

    // Auto-provision Google Drive folder if missing and connected
    useEffect(() => {
        const autoProvisionFolder = async () => {
            const isJobDoc = formData.document_type === 'Job' || !!formData.assigned_job_no;
            if (isNew || !formData.id || !isJobDoc || formData.drive_folder_id || formData.gdrive_folder_id) return;
            if (partners.length === 0 || !settings) return; // Wait for master data
            
            const isAuthed = await checkGoogleAuth();
            if (!isAuthed) return;

            if (isProvisioningFolderRef.current) return;
            isProvisioningFolderRef.current = true;

            try {
                // 1. Check if another document in the same suite already has a drive_folder_id
                let targetFolderId = null;
                const docJobNo = formData.assigned_job_no || formData.document_no;
                if (docJobNo) {
                    const { data: suiteDocs } = await supabase
                        .from('workflow_documents')
                        .select('drive_folder_id')
                        .eq('assigned_job_no', docJobNo)
                        .not('drive_folder_id', 'is', null);
                    
                    const found = suiteDocs?.find(d => d.drive_folder_id);
                    if (found) {
                        targetFolderId = found.drive_folder_id;
                    }
                }

                // 2. If found, link this document to the existing folder
                if (targetFolderId) {
                    setFormData(prev => ({ ...prev, drive_folder_id: targetFolderId }));
                    await supabase.from('workflow_documents').update({ drive_folder_id: targetFolderId }).eq('id', formData.id);
                    setExplorerFolderId(targetFolderId);
                    const projName = getProjectFolderName();
                    setExplorerPath([{ id: targetFolderId, name: projName }]);
                    console.log('Linked to existing suite folder:', targetFolderId);
                    return;
                }

                // 3. Otherwise, provision a brand new folder structure
                const folderId = await ensureJobFolder();
                if (folderId) {
                    setFormData(prev => ({ ...prev, drive_folder_id: folderId }));
                    await supabase.from('workflow_documents').update({ drive_folder_id: folderId }).eq('id', formData.id);
                    toast.success('Google Drive folder auto-provisioned!');
                }
            } catch (err) {
                console.error('Error during auto-provisioning folder:', err);
            } finally {
                isProvisioningFolderRef.current = false;
            }
        };

        autoProvisionFolder();
    }, [isNew, formData.id, formData.document_type, formData.assigned_job_no, formData.drive_folder_id, formData.gdrive_folder_id, partners, settings]);

    const fetchSignedProofs = async () => {
        const docNo = formData.assigned_job_no || formData.document_no || formData.enquiry_no;
        if (!docNo) return;
        setLoadingSignedProofs(true);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const targetFolderId = await getOrCreateFolder(token, 'SupportDocs', rootId);
            const files = await listFolderContent(token, targetFolderId);
            const nonFolderFiles = files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder');
            setSignedProofs(nonFolderFiles);
        } catch (err) {
            console.error('Error fetching signed proofs:', err);
        } finally {
            setLoadingSignedProofs(false);
        }
    };

    const fetchDeliveryProofs = async () => {
        if (isNew || !formData.id) return;
        setLoadingDeliveryProofs(true);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const targetFolderId = await getOrCreateFolder(token, 'SupportDocs', rootId);
            const files = await listFolderContent(token, targetFolderId);
            const deliveryFiles = files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder' && (f.name.toLowerCase().includes('delivery') || f.name.toLowerCase().includes('do')));
            setDeliveryProofs(deliveryFiles);
        } catch (err) {
            console.error('Error fetching delivery proofs:', err);
        } finally {
            setLoadingDeliveryProofs(false);
        }
    };

    const syncDeliveryProofs = async () => {
        if (isNew || !formData.id) return;
        setLoadingDeliveryProofs(true);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const supportDocsFolderId = await getOrCreateFolder(token, 'SupportDocs', rootId);
            const files = await listFolderContent(token, supportDocsFolderId);
            const proofFiles = files.filter(f => f.mimeType !== 'application/vnd.google-apps.folder');

            const { data: existingProofs, error } = await supabase
                .from('delivery_proofs')
                .select('signature_drive_id')
                .eq('document_id', formData.id);
            if (error) throw error;

            const existingIds = new Set((existingProofs || []).map(p => p.signature_drive_id));
            let insertedCount = 0;

            for (const file of proofFiles) {
                if (!existingIds.has(file.id)) {
                    await supabase.from('delivery_proofs').insert({
                        document_id: formData.id,
                        recipient_name: 'Synced Copy (' + file.name.substring(0, 15) + ')',
                        signature_drive_id: file.id,
                        gps_latitude: null,
                        gps_longitude: null,
                        location_name: 'Google Drive Sync',
                        delivered_at: file.createdTime || new Date().toISOString()
                    });
                    insertedCount++;
                }
            }

            if (insertedCount > 0) {
                alert(`Successfully synchronized ${insertedCount} new proofs from Google Drive!`);
            } else {
                alert('All proofs are already synchronized.');
            }
            fetchDeliveryProofs();
        } catch (err) {
            console.error('Error syncing delivery proofs:', err);
            alert('Sync failed: ' + err.message);
        } finally {
            setLoadingDeliveryProofs(false);
        }
    };

    const handleOpenSupportDocsDrive = async () => {
        const loadToast = toast.loading('Retrieving Google Drive SupportDocs folder...');
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            if (rootId) {
                const supportDocsFolderId = await getOrCreateFolder(token, 'SupportDocs', rootId);
                if (supportDocsFolderId) {
                    toast.dismiss(loadToast);
                    window.open(`https://drive.google.com/drive/folders/${supportDocsFolderId}`, '_blank');
                } else {
                    toast.dismiss(loadToast);
                    toast.error('Could not retrieve SupportDocs folder.');
                }
            } else {
                toast.dismiss(loadToast);
                toast.error('Could not retrieve job folder.');
            }
        } catch (err) {
            toast.dismiss(loadToast);
            toast.error('Failed to open SupportDocs folder: ' + err.message);
        }
    };

    const getDocumentDisplayName = (docOverride = null) => {
        const d = docOverride || formData;
        const p = partners.find(p => p.id === d.partner_id)?.name || 'Walk-in';
        const v = vessels.find(v => v.id === d.vessel_id)?.vessel_name || '';
        const l = workLocations.find(wl => wl.id === d.work_location_id)?.location_name || '';
        
        const vesselOrLocation = v || l || '';
        const description = (d.subject || '').trim();
        const docNo = d.document_no || 'Draft';
        
        let parts = [docNo];
        if (description) parts.push(description);
        if (vesselOrLocation) parts.push(vesselOrLocation);
        if (p) parts.push(p);
        
        return parts.join(' - ').replace(/[/\\?%*:|"<>]/g, '-');
    };

    const handleUploadSignedProofDirect = async (file) => {
        if (!file) return;
        setLoadingSignedProofs(true);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const signedFolderId = await getOrCreateFolder(token, 'SupportDocs', rootId);
            
            const result = await uploadFileToDrive(token, file, { folderId: signedFolderId });
            const proofUrl = `https://drive.google.com/file/d/${result.id}/view`;

            const newAttachments = [...(formData.attachment_urls || []), proofUrl];
            setFormData(prev => ({ ...prev, attachment_urls: newAttachments }));
            
            alert('Signed proof uploaded successfully!');
            fetchSignedProofs();
        } catch (err) {
            console.error('Proof upload failed:', err);
            alert('Upload failed: ' + err.message);
        } finally {
            setLoadingSignedProofs(false);
        }
    };

    const handleUploadPODirect = async (file) => {
        if (!file || !formData.assigned_job_no) return;
        setSaving(true);
        try {
            const token = getStoredToken();
            const year = new Date(formData.issue_date).getFullYear().toString();
            const rootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
            
            const projName = getProjectFolderName();
            const projectFolderId = await provisionFullProjectStructure(token, rootId, year, projName);
            const targetFolderId = projectFolderId;
            
            let poUrl = '';
            if (file.isGoogleDrive) {
                const copiedFile = await copyFile(token, file.id, targetFolderId);
                poUrl = `https://drive.google.com/file/d/${copiedFile.id}/view`;
            } else {
                const result = await uploadFileToDrive(token, file, { folderId: targetFolderId });
                poUrl = `https://drive.google.com/file/d/${result.id}/view`;
            }

            // Update state and DB
            setFormData(prev => ({ ...prev, customer_po_attachment_url: poUrl }));
            
            await supabase.from('workflow_documents').update({ 
                customer_po_attachment_url: poUrl,
                attachment_urls: [...(formData.attachment_urls || []), poUrl]
            }).eq('assigned_job_no', formData.assigned_job_no);

            alert('Purchase Order uploaded and synced successfully!');
        } catch (err) {
            console.error('PO upload failed:', err);
            alert('Upload failed: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const fetchGallery = async () => {
        const docNo = formData.assigned_job_no || formData.document_no || formData.enquiry_no;
        if (!docNo) return;
        setLoadingGallery(true);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const mediaFolderId = await getOrCreateFolder(token, 'Photos & Gallery', rootId);
            setGalleryFolderId(mediaFolderId);
            const files = await listFolderContent(token, mediaFolderId);
            setGalleryFiles(files.filter(f => f.mimeType.startsWith('image/')));
        } catch (err) {
            console.error('Error fetching gallery:', err);
        } finally {
            setLoadingGallery(false);
        }
    };

    const fetchDriveAttachments = async () => {
        const docNo = formData.assigned_job_no || formData.document_no || formData.enquiry_no;
        if (!docNo) return;
        setLoadingDriveFiles(true);
        try {
            const isAuthed = await checkGoogleAuth();
            if (!isAuthed) return;
            
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            if (!rootId) return;

            // Fetch Photos & Gallery
            const mediaFolderId = await getOrCreateFolder(token, 'Photos & Gallery', rootId);
            setGalleryFolderId(mediaFolderId);
            const mediaFiles = await listFolderContent(token, mediaFolderId);
            setGalleryFiles(mediaFiles.filter(f => f.mimeType.startsWith('image/') || f.name.match(/\.(jpg|jpeg|png|gif|webp)$/i)));

            // Fetch Worksuite
            const worksuiteId = await getOrCreateFolder(token, 'Worksuite', rootId);
            setWorksuiteFolderId(worksuiteId);
            const wFiles = await listFolderContent(token, worksuiteId);
            setWorksuiteFiles(wFiles);

            // Fetch SupportDocs
            const supportId = await getOrCreateFolder(token, 'SupportDocs', rootId);
            setSupportDocsFolderId(supportId);
            const sFiles = await listFolderContent(token, supportId);
            setSupportDocsFiles(sFiles);

            // Fetch SupplierBills&Expenses
            const billsId = await getOrCreateFolder(token, 'SupplierBills&Expenses', rootId);
            setSupplierBillsFolderId(billsId);
            const sbFiles = await listFolderContent(token, billsId);
            setSupplierBillsFiles(sbFiles);
        } catch (err) {
            console.error('Error fetching drive attachments:', err);
        } finally {
            setLoadingDriveFiles(false);
        }
    };

    const attachDriveFile = async (fileInfo) => {
        if (saving) return;
        setSaving(true);
        try {
            const token = getStoredToken();
            const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileInfo.id}?alt=media`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!response.ok) throw new Error('Failed to retrieve file content from Google Drive');
            const blob = await response.blob();
            const file = new File([blob], fileInfo.name, { type: fileInfo.mimeType || 'application/octet-stream' });
            // Tag with driveFileId so large files (>1.5 MB) can be fetched directly by the backend without hitting Vercel's 4.5MB HTTP body limit
            file.driveFileId = fileInfo.id;
            
            setEmailPreview(prev => ({
                ...prev,
                attachments: [...(prev.attachments || []), file]
            }));
        } catch (err) {
            console.error('Failed to attach Drive file:', err);
            alert('Failed to attach: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const viewAutoAttachedPDF = async () => {
        setSaving(true);
        try {
            const isFloat = emailPreview?.isFloat;
            const targetDocId = isFloat ? emailPreview.floatDocId : id;
            
            let pdfBlob;
            if (isFloat) {
                console.log('Generating PDF for floated RFQ preview...');
                const { data: floatDoc, error } = await getWorkflowDocumentById(targetDocId);
                if (error) throw error;
                pdfBlob = await generateSleekPDF({
                    ...floatDoc,
                    partners: floatDoc.partners || partners.find(p => p.id === floatDoc.partner_id),
                    vessels: floatDoc.vessels || vessels.find(v => v.id === floatDoc.vessel_id),
                    work_locations: floatDoc.work_locations || workLocations.find(wl => wl.id === floatDoc.work_location_id),
                    contacts: floatDoc.contacts || contacts.find(c => c.id === floatDoc.contact_id)
                }, settings, 'blob');
            } else {
                console.log('Generating PDF for current document preview...');
                pdfBlob = await generateSleekPDF({
                    ...formData,
                    items: lineItems,
                    partners: partners.find(p => p.id === formData.partner_id),
                    vessels: vessels.find(v => v.id === formData.vessel_id),
                    work_locations: workLocations.find(wl => wl.id === formData.work_location_id),
                    contacts: contacts.find(c => c.id === formData.contact_id)
                }, settings, 'blob');
            }
            
            const fileURL = URL.createObjectURL(pdfBlob);
            window.open(fileURL, '_blank');
        } catch (err) {
            console.error('Failed to preview PDF:', err);
            alert('Failed to preview PDF: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const viewAttachedFile = (file) => {
        try {
            const fileURL = URL.createObjectURL(file);
            window.open(fileURL, '_blank');
        } catch (err) {
            console.error('Failed to view file:', err);
            alert('Failed to view file: ' + err.message);
        }
    };

    const viewInvoicePDF = async (docId) => {
        setSaving(true);
        try {
            console.log('Generating PDF for suite invoice preview...', docId);
            const { data: doc, error } = await getWorkflowDocumentById(docId);
            if (error) throw error;
            if (!doc) throw new Error("Invoice document not found.");
            
            const pdfBlob = await generateSleekPDF({
                ...doc,
                partners: doc.partners || partners.find(p => p.id === doc.partner_id),
                vessels: doc.vessels || vessels.find(v => v.id === doc.vessel_id),
                work_locations: doc.work_locations || workLocations.find(wl => wl.id === doc.work_location_id)
            }, settings, 'blob');
            
            const fileURL = URL.createObjectURL(pdfBlob);
            window.open(fileURL, '_blank');
        } catch (err) {
            console.error('Failed to preview invoice PDF:', err);
            alert('Failed to preview invoice PDF: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleGalleryUpload = async (file) => {
        if (!file) return;
        setLoadingGallery(true);
        setGalleryUploadProgress(0);
        setGalleryUploadSuccess(false);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const mediaFolderId = await getOrCreateFolder(token, 'Photos & Gallery', rootId);
            
            if (file.isGoogleDrive) {
                await copyFile(token, file.id, mediaFolderId);
            } else {
                await uploadFileToDrive(token, file, { 
                    folderId: mediaFolderId,
                    onProgress: (pct) => setGalleryUploadProgress(pct)
                });
            }
            
            setGalleryUploadSuccess(true);
            setTimeout(() => setGalleryUploadSuccess(false), 3000);
            fetchGallery();
        } catch (err) {
            console.error('Gallery upload failed:', err);
            alert('Upload failed: ' + err.message);
        } finally {
            setLoadingGallery(false);
            setGalleryUploadProgress(0);
        }
    };

    const [isDragging, setIsDragging] = useState(false);

    useEffect(() => {
        if (activeTab !== 'gallery') return;
        
        const handleGlobalPaste = (e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            
            const files = [];
            for (const item of items) {
                if (item.type.indexOf('image') !== -1) {
                    const file = item.getAsFile();
                    if (file) files.push(file);
                }
            }
            
            if (files.length > 0) {
                e.preventDefault();
                const uploadSequence = async () => {
                    for (const f of files) {
                        const extension = f.name?.split('.').pop() || 'png';
                        const name = `pasted_image_${Date.now()}.${extension}`;
                        const renamedFile = new File([f], name, { type: f.type });
                        await handleGalleryUpload(renamedFile);
                    }
                };
                uploadSequence();
            }
        };

        window.addEventListener('paste', handleGlobalPaste);
        return () => window.removeEventListener('paste', handleGlobalPaste);
    }, [activeTab, id]);

    const handleDragOver = (e) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        setIsDragging(false);
    };

    const handleDrop = async (e) => {
        e.preventDefault();
        setIsDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
            const imageFiles = files.filter(f => f.type.startsWith('image/'));
            if (imageFiles.length === 0) {
                alert('Only image files are supported in the Photos & Media tab.');
                return;
            }
            for (const f of imageFiles) {
                await handleGalleryUpload(f);
            }
        }
    };

    const fetchExpenses = async () => {
        setLoadingExpenses(true);
        const { data } = await getJobExpenses(id);
        if (data) setExpenses(data);
        setLoadingExpenses(false);
    };

    const addExpenseRow = () => {
        setExpenseModal({ isOpen: true, data: null });
    };

    const updateExpenseRow = (index, field, value) => {
        const updated = [...expenses];
        updated[index][field] = value;

        // Recalculate totals
        if (['unit_price', 'quantity', 'gst_rate', 'gst_amount'].includes(field)) {
            const up = parseFloat(updated[index].unit_price) || 0;
            const qty = parseFloat(updated[index].quantity) || 0;
            const sub = up * qty;
            updated[index].total_before_tax = sub;
            
            // If field isn't gst_amount, auto-calculate amount based on rate
            if (field !== 'gst_amount') {
                const rate = parseFloat(updated[index].gst_rate) || 0;
                updated[index].gst_amount = sub * (rate / 100);
            }
            
            updated[index].grand_total = sub + (parseFloat(updated[index].gst_amount) || 0);
        }

        setExpenses(updated);
    };

    const handleSaveExpense = async (index) => {
        const row = expenses[index];
        if (!row.supplier_id) {
            alert('Please select a supplier');
            return;
        }
        const { data, error } = await saveJobExpense(row);
        if (error) {
            alert('Error saving expense: ' + error.message);
        } else {
            const updated = [...expenses];
            updated[index] = data;
            setExpenses(updated);
        }
    };

    const handleDeleteExpense = async (index) => {
        const row = expenses[index];
        if (!window.confirm('Delete this expense record?')) return;
        
        if (!row.id.startsWith('temp_')) {
            const { error } = await deleteJobExpense(row.id);
            if (error) {
                alert('Error deleting: ' + error.message);
                return;
            }
        }
        
        const updated = expenses.filter((_, i) => i !== index);
        setExpenses(updated);
    };

    const handleDeleteExpenseById = async (id) => {
        if (!window.confirm('Delete this expense record?')) return;
        
        if (!id.startsWith('temp_')) {
            const { error } = await deleteJobExpense(id);
            if (error) {
                alert('Error deleting: ' + error.message);
                return;
            }
        }
        
        setExpenses(prev => prev.filter(e => e.id !== id));
    };

    const handleBillUpload = async (index, file) => {
        if (!file) return;
        
        const updated = [...expenses];
        updated[index].uploading = true;
        setExpenses(updated);

        try {
            const token = getStoredToken();
            const folderId = await ensureJobFolder(); // Get or create root
            const financeFolder = folderId;
            
            const result = await uploadFileToDrive(token, file, { folderId: financeFolder });
            
            // Save link to DB
            const fileUrl = `https://drive.google.com/file/d/${result.id}/view`;
            const { data, error } = await saveJobExpense({ ...expenses[index], bill_url: fileUrl });
            
            if (error) throw error;
            
            const final = [...expenses];
            final[index] = { ...data, uploading: false };
            setExpenses(final);
        } catch (err) {
            console.error('Upload failed:', err);
            alert('Upload failed: ' + err.message);
            const reset = [...expenses];
            reset[index].uploading = false;
            setExpenses(reset);
        }
    };

    const fetchPayments = async () => {
        setLoadingPayments(true);
        const { customerPayments: cp, supplierPayments: sp } = await getJobPayments(id);
        setCustomerPayments(cp);
        setSupplierPayments(sp);
        
        try {
            const { data: je } = await getJobExpenses(id);
            if (je) {
                setJobExpenses(je);
            }
        } catch (err) {
            console.error('Error fetching job expenses:', err);
        }

        // Fetch suite documents as well to keep ledger up-to-date
        const jobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
        if (jobNo) {
            try {
                const { data: suiteData } = await supabase
                    .from('workflow_documents')
                    .select('id, document_no, document_type, status, total_amount, currency, issue_date, tax_amount, attachment_urls')
                    .eq('assigned_job_no', jobNo)
                    .eq('company_id', profile.company_id)
                    .order('issue_date', { ascending: true });
                
                if (suiteData) {
                    setWorkflowDocs(suiteData);
                }
            } catch (err) {
                console.error('Error fetching suite documents for payments:', err);
            }
        }

        setLoadingPayments(false);
    };

    // ─── Job Document Suite Panel helpers ──────────────────────────────────────
    const fetchSuiteDocsPanel = async (jobNoOverride = null) => {
        const jobNo = jobNoOverride
            || formData.assigned_job_no
            || (formData.document_type === 'Job' ? formData.document_no : '');
        if (!jobNo || !profile?.company_id) return;
        setLoadingSuiteDocs(true);
        try {
            const { data } = await fetchSuiteDocuments(jobNo, profile.company_id);
            if (data) setSuiteDocs(data);
        } catch (err) {
            console.error('Error fetching suite docs panel:', err);
        } finally {
            setLoadingSuiteDocs(false);
        }
    };

    const handleDeleteSuiteDoc = async (doc) => {
        if (!window.confirm(
            `Delete "${doc.document_type} — ${doc.document_no}"?\n\nThis action cannot be undone.`
        )) return;
        try {
            const { error } = await deleteWorkflowDocument(doc.id);
            if (error) throw error;
            toast.success(`${doc.document_type} ${doc.document_no} deleted.`);
            fetchSuiteDocsPanel();
        } catch (err) {
            console.error('Delete suite doc failed:', err);
            toast.error('Delete failed: ' + err.message);
        }
    };

    const handleCopyText = async (text, idKey = null, label = 'Document Number') => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            if (idKey) {
                setCopiedDocId(idKey);
                setTimeout(() => setCopiedDocId(null), 2000);
            }
            toast.success(`Copied ${label}: ${text}`);
        } catch (err) {
            try {
                const textArea = document.createElement('textarea');
                textArea.value = text;
                textArea.style.position = 'fixed';
                textArea.style.opacity = '0';
                document.body.appendChild(textArea);
                textArea.focus();
                textArea.select();
                document.execCommand('copy');
                document.body.removeChild(textArea);
                if (idKey) {
                    setCopiedDocId(idKey);
                    setTimeout(() => setCopiedDocId(null), 2000);
                }
                toast.success(`Copied ${label}: ${text}`);
            } catch (fbErr) {
                console.error('Failed to copy to clipboard:', fbErr);
                toast.error('Could not copy to clipboard');
            }
        }
    };

    const handleDuplicateSuiteDoc = async (doc) => {
        if (!doc?.id) return;
        if (!window.confirm(
            `Duplicate "${doc.document_type} — ${doc.document_no}"?\n\nA new copy will be created within this Job Suite with a newly assigned number and all line items intact.`
        )) return;

        setDuplicatingSuiteDocId(doc.id);
        const toastId = toast.loading(`Duplicating ${doc.document_type} ${doc.document_no}...`);
        try {
            const effectiveJobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
            const { data: newDoc, error } = await duplicateWorkflowDocument(doc.id, {
                assigned_job_no: effectiveJobNo || doc.assigned_job_no || null
            });
            if (error) throw error;
            toast.success(`Created duplicate: ${newDoc.document_type} (${newDoc.document_no})`, { id: toastId });
            await fetchSuiteDocsPanel();
        } catch (err) {
            console.error('Duplicate suite doc failed:', err);
            toast.error('Duplicate failed: ' + (err.message || 'Unknown error'), { id: toastId });
        } finally {
            setDuplicatingSuiteDocId(null);
        }
    };

    // Returns "Invoice #2", "DO #1" etc. for a given doc within suiteDocs
    const getSuiteDocSequenceLabel = (doc, allDocs) => {
        const sameType = allDocs.filter(d => d.document_type === doc.document_type);
        const idx = sameType.findIndex(d => d.id === doc.id);
        return `#${idx + 1}`;
    };

    // Helper to find duplicates in suiteDocs grouped by document_type
    const getDuplicateDocGroups = (docs) => {
        if (!docs || docs.length === 0) return {};
        const groups = {};
        docs.forEach(doc => {
            if (doc.status === 'Cancelled') return;
            const docType = doc.document_type;
            if (!groups[docType]) groups[docType] = [];
            groups[docType].push(doc);
        });
        const duplicates = {};
        Object.entries(groups).forEach(([docType, list]) => {
            if (list.length > 1) {
                // Sort newest updated first
                list.sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0));
                duplicates[docType] = list;
            }
        });
        return duplicates;
    };

    const handleCleanDuplicatesApproval = async (groups) => {
        if (!groups || Object.keys(groups).length === 0) return;
        setCleaningDuplicates(true);
        const toastId = toast.loading('Deleting previous duplicate document(s)...');
        try {
            let deleteCount = 0;
            for (const [docType, list] of Object.entries(groups)) {
                // Keep the first item (latest updated)
                const toKeep = list[0];
                const toDelete = list.slice(1);
                for (const doc of toDelete) {
                    const { error } = await deleteWorkflowDocument(doc.id);
                    if (error) {
                        console.error(`Failed to delete duplicate ${doc.document_no}:`, error);
                    } else {
                        deleteCount++;
                    }
                }
            }
            toast.dismiss(toastId);
            toast.success(`Successfully removed ${deleteCount} previous duplicate document(s)! Latest documents retained.`);
            setDuplicateCleanupModal({ isOpen: false, groups: {} });
            fetchSuiteDocsPanel();
        } catch (err) {
            toast.dismiss(toastId);
            console.error('Error cleaning duplicates:', err);
            toast.error('Failed to clean duplicates: ' + err.message);
        } finally {
            setCleaningDuplicates(false);
        }
    };

    // ⚡ Simultaneous Edit / Sync between Tax Invoice and Delivery Order
    const handleSyncToCounterpart = async (targetDocOverride = null, silent = false) => {
        const target = targetDocOverride || pairedCounterpart;
        if (!target || !target.id) {
            if (!silent) toast.error('No paired Delivery Order or Tax Invoice found for this Job.');
            return;
        }
        try {
            const { data: targetDoc, error: fetchErr } = await getWorkflowDocumentById(target.id);
            if (fetchErr || !targetDoc) {
                throw new Error(fetchErr ? fetchErr.message : 'Could not load target document');
            }

            // Map line items to target document
            const isTargetDO = targetDoc.document_type === 'Delivery Order' || targetDoc.document_type === 'Packing List';
            const syncedItems = lineItems.map((item, idx) => {
                const existingTargetItem = (targetDoc.items || [])[idx];
                let effectiveUnitPrice = item.unit_price;
                if (isTargetDO) {
                    effectiveUnitPrice = 0;
                } else if ((!effectiveUnitPrice || Number(effectiveUnitPrice) === 0) && existingTargetItem && Number(existingTargetItem.unit_price) > 0) {
                    effectiveUnitPrice = existingTargetItem.unit_price;
                }
                const qty = parseFloat(item.quantity) || 0;
                const price = parseFloat(effectiveUnitPrice) || 0;
                const amt = Math.round(qty * price * 100) / 100;

                return {
                    ...item,
                    id: undefined,
                    document_id: targetDoc.id,
                    unit_price: effectiveUnitPrice,
                    amount: isTargetDO ? 0 : (item.amount || amt),
                    total_price: isTargetDO ? 0 : (item.total_price || amt),
                    sort_order: item.sort_order ?? idx
                };
            });

            let subtotal = 0;
            let discAmt = 0;
            let taxAmount = 0;
            let totalAmount = 0;
            if (!isTargetDO) {
                subtotal = syncedItems.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
                subtotal = Math.round(subtotal * 100) / 100;
                if (discountType === 'percent') {
                    const dPct = parseFloat(formData.discount_percent) || 0;
                    discAmt = Math.round(subtotal * (dPct / 100) * 100) / 100;
                } else {
                    discAmt = Math.round((parseFloat(formData.discount_amount) || 0) * 100) / 100;
                }
                const discountedSub = subtotal - discAmt;
                taxAmount = syncedItems.reduce((acc, curr) => {
                    if (curr.is_section || curr.is_note || curr.tax_enabled === false) return acc;
                    const tRate = parseFloat(curr.tax_rate ?? 9) || 0;
                    const itemAmount = parseFloat(curr.amount) || 0;
                    const itemWeight = subtotal > 0 ? itemAmount / subtotal : 0;
                    const itemDiscountedAmount = itemAmount - (discAmt * itemWeight);
                    return acc + (itemDiscountedAmount * (tRate / 100));
                }, 0);
                taxAmount = Math.round(taxAmount * 100) / 100;
                totalAmount = Math.round((discountedSub + taxAmount) * 100) / 100;
            }

            const updatedTargetData = {
                ...targetDoc,
                partner_id: formData.partner_id,
                vessel_id: formData.vessel_id,
                work_location_id: formData.work_location_id,
                contact_id: formData.contact_id,
                customer_ref: formData.customer_ref,
                subject: formData.subject,
                currency: formData.currency,
                exchange_rate: formData.exchange_rate,
                discount_percent: isTargetDO ? targetDoc.discount_percent : formData.discount_percent,
                discount_amount: isTargetDO ? targetDoc.discount_amount : discAmt,
                subtotal: isTargetDO ? targetDoc.subtotal : subtotal,
                tax_amount: isTargetDO ? targetDoc.tax_amount : taxAmount,
                total_amount: isTargetDO ? targetDoc.total_amount : totalAmount,
                items: syncedItems,
                updated_at: new Date().toISOString()
            };

            const { error: saveErr } = await saveWorkflowDocument(updatedTargetData, syncedItems);
            if (saveErr) throw saveErr;

            if (!silent) {
                toast.success(`⚡ Synced line items & details to ${targetDoc.document_type} (${targetDoc.document_no})!`, { duration: 4000 });
            }
            fetchSuiteDocsPanel();
        } catch (err) {
            console.error('Failed to sync to counterpart:', err);
            if (!silent) toast.error('Sync failed: ' + err.message);
        }
    };

    const SUITE_DOC_TYPES = [
        'Delivery Order',
        'Tax Invoice',
        'Credit Note',
        'Proforma Invoice',
        'Purchase Order',
        'Packing List',
        'Service Report',
        'Order Acknowledgment',
        'Quotation',
    ];

    const SUITE_DOC_COLORS = {
        'Job':                  { bg: '#dcfce7', color: '#15803d', border: '#bbf7d0' },
        'Quotation':            { bg: '#eef2ff', color: '#4f46e5', border: '#c7d2fe' },
        'Purchase Order':       { bg: '#f3e8ff', color: '#7c3aed', border: '#ddd6fe' },
        'Delivery Order':       { bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' },
        'Tax Invoice':          { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
        'Credit Note':          { bg: '#fff1f2', color: '#e11d48', border: '#fecdd3' },
        'Proforma Invoice':     { bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
        'Packing List':         { bg: '#f0fdfa', color: '#0f766e', border: '#99f6e4' },
        'Service Report':       { bg: '#fdf2f8', color: '#be185d', border: '#fbcfe8' },
        'Order Acknowledgment': { bg: '#f0f9ff', color: '#0369a1', border: '#bae6fd' },
    };
    // ──────────────────────────────────────────────────────────────────────────

    const handleSavePayment = async (type, paymentData) => {
        const saver = type === 'customer' ? saveCustomerPayment : saveSupplierPayment;
        const { data, error } = await saver({ ...paymentData, company_id: profile?.company_id, job_id: id });
        if (error) {
            alert('Error saving payment: ' + error.message);
        } else {
            fetchPayments();
            setPaymentModal({ isOpen: false, type: null, data: null });
        }
    };

    const handleDeletePayment = async (type, paymentId) => {
        if (!window.confirm('Delete this payment record?')) return;
        const { error } = await deletePayment(type, paymentId);
        if (error) alert('Error deleting: ' + error.message);
        else fetchPayments();
    };

    const handlePaymentProofUpload = async (type, paymentId, file) => {
        if (!file) return;
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            const targetFolder = rootId;
            const result = await uploadFileToDrive(token, file, { folderId: targetFolder });
            const proofUrl = `https://drive.google.com/file/d/${result.id}/view`;
            
            if (type === 'supplier') {
                await saveJobExpense({ id: paymentId, bill_url: proofUrl });
                fetchExpenses();
            } else {
                await saveCustomerPayment({ id: paymentId, proof_url: proofUrl });
                fetchPayments();
            }
        } catch (err) {
            console.error('Proof upload failed:', err);
            alert('Proof upload failed: ' + err.message);
        }
    };

    const handleExplorerNavigate = (folder) => {
        setExplorerPath(prev => [...prev, { id: folder.id, name: folder.name }]);
        setExplorerFolderId(folder.id);
        fetchExplorerFiles(folder.id, false); // Not root anymore
    };

    const handleExplorerBack = (index) => {
        const newPath = explorerPath.slice(0, index + 1);
        const target = newPath[newPath.length - 1];
            setExplorerPath(newPath);
        setExplorerFolderId(target.id);
        fetchExplorerFiles(target.id, newPath.length === 1); // Only root if path length is 1
    };

    const handleExplorerDelete = async (fileId, fileName) => {
        if (!window.confirm(`Are you sure you want to delete "${fileName}" from Google Drive?`)) return;
        setLoadingExplorer(true);
        try {
            const token = getStoredToken();
            await deleteFile(token, fileId);
            fetchExplorerFiles();
        } catch (err) {
            console.error('Delete error:', err);
            alert('Failed to delete file.');
            setLoadingExplorer(false);
        }
    };

    const handleOpenPartnerVault = async () => {
        if (!formData.partner_id) {
            toast.error("Please select a partner first.");
            return;
        }
        const loadToast = toast.loading('Opening Partner Vault in Google Drive...');
        try {
            const token = getStoredToken();
            if (!token) {
                toast.dismiss(loadToast);
                toast.error('Google Drive is not authenticated. Please connect Google Drive first.');
                return;
            }
            const partner = partners.find(p => p.id === formData.partner_id);
            if (!partner?.name) {
                toast.dismiss(loadToast);
                toast.error('Partner name not found.');
                return;
            }
            const rootParentId = settings?.gdrive_partners_root_id || settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
            const res = await provisionPartnerStructure(token, partner.name, rootParentId);
            toast.dismiss(loadToast);
            if (res?.link) {
                window.open(res.link, '_blank');
            } else if (res?.id) {
                window.open(`https://drive.google.com/drive/folders/${res.id}`, '_blank');
            }
        } catch (err) {
            toast.dismiss(loadToast);
            console.error('Partner Vault error:', err);
            toast.error('Failed to open partner vault: ' + (err.message || 'Error'));
        }
    };

    const handleExplorerUpload = async (e) => {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;

        setUploadingExplorer(true);
        setUploadProgress(0);
        try {
            const token = getStoredToken();
            const rootId = await ensureJobFolder();
            for (let i = 0; i < files.length; i++) {
                await uploadFileToDrive(token, files[i], { folderId: rootId });
                setUploadProgress(((i + 1) / files.length) * 100);
            }
            fetchExplorerFiles();
        } catch (err) {
            console.error('Upload error:', err);
            alert('Failed to upload files.');
        } finally {
            setUploadingExplorer(false);
            setUploadProgress(0);
        }
    };

    const autoUploadPDF = async (docData) => {
        try {
            const token = getStoredToken();
            const pdfBlob = await generateSleekPDF({
                ...docData,
                items: lineItems,
                partners: partners.find(p => p.id === docData.partner_id),
                vessels: vessels.find(v => v.id === docData.vessel_id),
                work_locations: workLocations.find(wl => wl.id === docData.work_location_id),
                contacts: contacts.find(c => c.id === docData.contact_id)
            }, settings, 'blob');
            
            // Provision folder
            const year = new Date(docData.issue_date).getFullYear().toString();
            const projName = getProjectFolderName();
            const rootId = await provisionFullProjectStructure(token, settings?.gdrive_celron_root_id, year, projName);
            
            // Route auto-generated PDFs to the 'Worksuite' subfolder
            const targetFolderId = await getOrCreateFolder(token, 'Worksuite', rootId);
            
            const filename = `${getDocumentDisplayName(docData)}.pdf`;
            await uploadFileToDrive(token, new File([pdfBlob], filename, { type: 'application/pdf' }), { folderId: targetFolderId });
        } catch (err) {
            console.warn('Auto-upload PDF background task failed:', err);
        }
    };

    const fetchDocument = async () => {
        setLoading(true);
        console.log('Fetching document with ID:', id);
        try {
            const { data, error } = await getWorkflowDocumentById(id);
            if (error) {
                console.error('Fetch error:', error);
                alert('Error loading document: ' + error.message);
            } else if (data) {
                console.log('Document loaded:', data);
                const loadedZeroTotal = Boolean(
                    data.zero_total || 
                    data.is_zero_total || 
                    data.delivery_verification?.zero_total || 
                    data.delivery_verification?.is_zero_total
                );

                // Normalize partners and contacts if returned as array
                let docPartner = Array.isArray(data.partners) ? data.partners[0] : data.partners;
                let docContact = Array.isArray(data.contacts) ? data.contacts[0] : data.contacts;

                // If partner_id is present but docPartner isn't populated, fetch it directly
                if (data.partner_id && (!docPartner || !docPartner.id)) {
                    try {
                        const { data: pFound } = await supabase.from('partners').select('*').eq('id', data.partner_id).maybeSingle();
                        if (pFound) docPartner = pFound;
                    } catch (e) {
                        console.warn('Could not direct-fetch partner for doc:', e);
                    }
                }

                // If contact_id is present but docContact isn't populated, fetch it directly
                if (data.contact_id && (!docContact || !docContact.id)) {
                    try {
                        const { data: cFound } = await supabase.from('contacts').select('*').eq('id', data.contact_id).maybeSingle();
                        if (cFound) docContact = cFound;
                    } catch (e) {
                        console.warn('Could not direct-fetch contact for doc:', e);
                    }
                }

                // If partner_id is present, also fetch all contacts for this partner!
                if (data.partner_id) {
                    try {
                        const pContacts = await getContactsByPartner(data.partner_id);
                        if (pContacts && pContacts.length > 0) {
                            setContacts(prev => {
                                const map = new Map(prev.map(c => [c.id, c]));
                                pContacts.forEach(c => map.set(c.id, c));
                                if (docContact) map.set(docContact.id, docContact);
                                return Array.from(map.values());
                            });
                        }
                    } catch (e) {
                        console.warn('Could not load contacts by partner for doc:', e);
                    }
                }

                if (docPartner) {
                    setPartners(prev => {
                        const map = new Map(prev.map(p => [p.id, p]));
                        map.set(docPartner.id, docPartner);
                        return Array.from(map.values());
                    });
                }

                if (docContact) {
                    setContacts(prev => {
                        const map = new Map(prev.map(c => [c.id, c]));
                        map.set(docContact.id, docContact);
                        return Array.from(map.values());
                    });
                }

                setFormData(prev => ({ 
                    ...prev, 
                    ...data,
                    partners: docPartner || prev.partners,
                    contacts: docContact || prev.contacts,
                    zero_total: loadedZeroTotal,
                    is_zero_total: loadedZeroTotal,
                    delivery_verification: {
                        ...(data.delivery_verification || {}),
                        zero_total: loadedZeroTotal,
                        is_zero_total: loadedZeroTotal
                    }
                }));
                if (data.updated_at || data.created_at) {
                    setLastSavedTime(data.updated_at || data.created_at);
                }
                
                // Deduplicate items on load to fix any existing database repeats
                // We use a more robust key to handle null/undefined and whitespace
                const rawItems = data.items || [];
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
                
                setLineItems(uniqueItems);

                // Fetch other docs in the same job suite
                if (data.assigned_job_no) {
                    setOriginalJobNo(data.assigned_job_no);
                    const { data: suiteData } = await supabase
                        .from('workflow_documents')
                        .select('id, document_no, document_type, status, total_amount, currency, issue_date, tax_amount, attachment_urls')
                        .eq('assigned_job_no', data.assigned_job_no)
                        .eq('company_id', profile.company_id)
                        .order('issue_date', { ascending: true });
                    
                    if (suiteData) {
                        setWorkflowDocs(suiteData);
                    }
                }

                // If Credit Note, fetch parent Tax Invoice details for Revenue and Costing calculations
                if (data.document_type === 'Credit Note' || resolveDocType(type) === 'Credit Note') {
                    let inv = null;
                    if (data.original_document_id) {
                        const { data: origDoc } = await supabase
                            .from('workflow_documents')
                            .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                            .eq('id', data.original_document_id)
                            .maybeSingle();
                        inv = origDoc;
                    }
                    if (!inv && data.original_invoice_no && profile?.company_id) {
                        const { data: origDoc } = await supabase
                            .from('workflow_documents')
                            .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                            .eq('document_no', data.original_invoice_no)
                            .eq('company_id', profile.company_id)
                            .maybeSingle();
                        inv = origDoc;
                    }
                    if (!inv && data.assigned_job_no && profile?.company_id) {
                        const { data: origDoc } = await supabase
                            .from('workflow_documents')
                            .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                            .eq('assigned_job_no', data.assigned_job_no)
                            .eq('company_id', profile.company_id)
                            .in('document_type', ['Tax Invoice', 'Proforma Invoice'])
                            .order('issue_date', { ascending: false })
                            .limit(1)
                            .maybeSingle();
                        inv = origDoc;
                    }
                    if (inv) {
                        setLinkedInvoiceDoc(inv);
                    }
                }

                // Fetch linked customer enquiry details
                if (data.enquiry_id) {
                    const { data: enq } = await supabase
                        .from('customer_enquiries')
                        .select('id, enquiry_no, customer_name, subject, status, issue_date')
                        .eq('id', data.enquiry_id)
                        .maybeSingle();
                    if (enq) setLinkedEnquiry(enq);
                }
            } else {
                console.warn('No data returned for ID:', id);
                alert('Document not found.');
            }
        } catch (err) {
            console.error('Unexpected fetch error:', err);
            alert('An unexpected error occurred while loading the document.');
        }
        setLoading(false);
        // Set discount type based on existing data
        if (formData.discount_percent > 0) setDiscountType('percent');
        else if (formData.discount_amount > 0) setDiscountType('lumpsum');
    };

    const initNewDocument = async () => {
        setLoading(true);
        try {
            const targetDocType = resolveDocType(type);
            const docTypeUpper = targetDocType?.toUpperCase();
            const isCN = docTypeUpper === 'CREDIT NOTE';
            const isAnithaDoc = ['Tax Invoice', 'Credit Note', 'Purchase Order', 'Delivery Order', 'Proforma Invoice', 'Packing List', 'Statement Of Account', 'Order Acknowledgment'].includes(targetDocType);

            const sourceEnquiryId = searchParams.get('sourceEnquiryId');
            const sourceIdParam = searchParams.get('source_id') || sourceId;
            const jobNoParam = searchParams.get('assigned_job_no') || '';

            // Enforce invoice linkage for Credit Notes if created without source_id
            if (isCN && !sourceIdParam) {
                try {
                    let invQuery = supabase
                        .from('workflow_documents')
                        .select('id, document_no, assigned_job_no, total_amount, currency, issue_date, partner_id, partners(name)')
                        .eq('company_id', profile?.company_id)
                        .eq('document_type', 'Tax Invoice')
                        .order('issue_date', { ascending: false });

                    if (jobNoParam) {
                        invQuery = invQuery.eq('assigned_job_no', jobNoParam);
                    }

                    const { data: invList } = await invQuery;
                    if (invList && invList.length > 0) {
                        if (invList.length === 1) {
                            const targetInv = invList[0];
                            navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(targetInv.assigned_job_no || jobNoParam || '')}&source_id=${targetInv.id}`, { replace: true });
                            setLoading(false);
                            return;
                        } else {
                            setCreditNotePickerModal({ isOpen: true, invoices: invList, jobNo: jobNoParam || '' });
                        }
                    } else {
                        toast.error(jobNoParam 
                            ? `Job ${jobNoParam} has no Tax Invoice. A Tax Invoice must be created first before issuing a Credit Note.` 
                            : 'No Tax Invoices found. A Credit Note must be linked to an existing Tax Invoice.'
                        );
                    }
                } catch (err) {
                    console.error('Error finding invoices for credit note:', err);
                }
            }

            if (sourceEnquiryId) {
                const { data: enq } = await supabase.from('customer_enquiries').select('*').eq('id', sourceEnquiryId).maybeSingle();
                if (enq) {
                    const effectiveJobNo = docTypeUpper === 'JOB' ? null : (jobNoParam || null);
                    const newNo = await generateDocNumber(profile.company_id, targetDocType, false, null, effectiveJobNo);
                    setFormData({
                        ...buildInitialFormData(targetDocType, profile, defaultIssue, defaultExpiry),
                        document_no: newNo,
                        partner_id: enq.customer_id || '',
                        contact_id: enq.contact_id || '',
                        vessel_id: enq.vessel_id || '',
                        work_location_id: enq.work_location_id || '',
                        subject: enq.subject || `Ref: ${enq.enquiry_no}`,
                        customer_ref: enq.customer_ref || '',
                        currency: 'SGD',
                        enquiry_id: enq.id,
                        notes: enq.notes || '',
                        assigned_job_no: docTypeUpper === 'JOB' ? newNo : (jobNoParam || ''),
                        terms_conditions: TC_PRESETS[targetDocType] || ''
                    });

                    if (enq.catalog_items && enq.catalog_items.length > 0) {
                        const inheritedItems = enq.catalog_items.map((item, idx) => ({
                            id: 'src-' + idx + '-' + Date.now(),
                            item_id: item.id,
                            description: item.name,
                            details: item.specification || '',
                            quantity: 1,
                            unit_price: item.selling_price || 0,
                            amount: item.selling_price || 0,
                            tax_enabled: true,
                            tax_rate: 9,
                            uom: 'UNIT(S)'
                        }));
                        setLineItems(inheritedItems);
                    } else {
                        setLineItems([{ id: 'temp-' + Date.now(), description: '', quantity: 1, unit_price: 0, tax_rate: 9, amount: 0, uom: 'UNIT(S)' }]);
                    }
                    if (jobNoParam) {
                        fetchSuiteDocsPanel(jobNoParam);
                    }
                    setLoading(false);
                    return;
                }
            }

            if (sourceIdParam) {
                const { data: sourceDoc } = await getWorkflowDocumentById(sourceIdParam);
                if (sourceDoc) {
                    if (isCN) {
                        setLinkedInvoiceDoc(sourceDoc);
                    }
                    let effectiveJobNo = sourceDoc.assigned_job_no || jobNoParam || (sourceDoc.document_type === 'Job' ? sourceDoc.document_no : '');
                    if (!effectiveJobNo && sourceDoc.document_no && isCN) {
                        const docParts = sourceDoc.document_no.split('-');
                        if (docParts.length > 1) {
                            effectiveJobNo = 'CEL-' + docParts.slice(1).join('-');
                        }
                    }

                    const newNo = await generateDocNumber(profile.company_id, targetDocType, false, null, effectiveJobNo || null);

                    setFormData({
                        ...buildInitialFormData(targetDocType, profile, defaultIssue, defaultExpiry),
                        document_no: newNo,
                        partner_id: sourceDoc.partner_id || '',
                        contact_id: sourceDoc.contact_id || '',
                        vessel_id: sourceDoc.vessel_id || '',
                        work_location_id: sourceDoc.work_location_id || '',
                        salesperson_name: isAnithaDoc ? 'ANITHA' : (sourceDoc.salesperson_name || profile?.full_name || 'N.R.KUMAR'),
                        salesperson_phone: isAnithaDoc ? '+6591090347' : (sourceDoc.salesperson_phone || profile?.phone || '+6597685891'),
                        salesperson_email: isAnithaDoc ? 'accounts@celron.net' : (sourceDoc.salesperson_email || profile?.professional_email || 'sales@celron.net'),
                        subject: isCN ? `Credit Note against Invoice #${sourceDoc.document_no}` : (sourceDoc.subject || `Derived from ${sourceDoc.document_no}`),
                        customer_ref: isCN ? sourceDoc.document_no : (sourceDoc.customer_ref || ''),
                        original_invoice_no: isCN ? sourceDoc.document_no : (sourceDoc.original_invoice_no || ''),
                        original_document_id: isCN ? sourceDoc.id : (sourceDoc.original_document_id || ''),
                        currency: sourceDoc.currency || 'SGD',
                        exchange_rate: sourceDoc.exchange_rate || 1.0,
                        base_currency: sourceDoc.base_currency || 'SGD',
                        tax_type: sourceDoc.tax_type || 'GST',
                        tax_rate: sourceDoc.tax_rate ?? 9,
                        discount: sourceDoc.discount || 0,
                        discount_amount: sourceDoc.discount_amount || 0,
                        discount_percent: sourceDoc.discount_percent || 0,
                        status: 'Draft',
                        terms: sourceDoc.terms || (TC_PRESETS[targetDocType] || ''),
                        notes: sourceDoc.notes || '',
                        vessel_name: sourceDoc.vessel_name || '',
                        location_name: sourceDoc.location_name || '',
                        customer_name: sourceDoc.customer_name || '',
                        subtotal: sourceDoc.subtotal || 0,
                        tax_amount: sourceDoc.tax_amount || 0,
                        total_amount: sourceDoc.total_amount || 0,
                        customer_po_no: sourceDoc.customer_po_no || '',
                        customer_po_date: sourceDoc.customer_po_date || '',
                        customer_po_by_id: sourceDoc.customer_po_by_id || '',
                        customer_po_attachment_url: sourceDoc.customer_po_attachment_url || '',
                        is_job: false,
                        assigned_job_no: effectiveJobNo,
                        payment_terms: sourceDoc.payment_terms || '',
                        job_id: sourceDoc.job_id || '',
                        enquiry_id: sourceDoc.enquiry_id || ''
                    });

                    if (sourceDoc.items && sourceDoc.items.length > 0) {
                        const inheritedItems = sourceDoc.items.map((item, idx) => ({
                            ...item,
                            id: 'src-' + idx + '-' + Date.now(),
                            document_id: undefined
                        }));
                        setLineItems(inheritedItems);
                    } else {
                        setLineItems([{ id: 'temp-' + Date.now(), description: '', quantity: 1, unit_price: 0, tax_rate: 9, amount: 0, uom: 'UNIT(S)' }]);
                    }

                    if (effectiveJobNo) {
                        fetchSuiteDocsPanel(effectiveJobNo);
                    }
                    setLoading(false);
                    return;
                }
            }

            if (linkedJobId) {
                const { getJobById } = await import('../../lib/workflowService');
                const jobRes = await getJobById(profile.company_id, linkedJobId);
                if (jobRes.data) {
                    const job = jobRes.data;
                    const enq = job.enquiries || {};
                    const effectiveJobNo = job.job_no || '';
                    const newNo = await generateDocNumber(profile.company_id, targetDocType, false, null, effectiveJobNo || null);
                    
                    setFormData({
                        ...buildInitialFormData(targetDocType, profile, defaultIssue, defaultExpiry),
                        document_no: newNo,
                        job_id: linkedJobId,
                        partner_id: enq.customer_id || '',
                        contact_id: job.contact_id || '',
                        vessel_id: job.vessel_id || enq.vessel_id || '',
                        work_location_id: job.work_location_id || enq.work_location_id || '',
                        subject: job.subject || enq.subject || `Ref: ${job.job_no}`,
                        customer_ref: job.customer_ref || enq.customer_ref || '',
                        assigned_job_no: effectiveJobNo,
                        notes: job.notes || '',
                        terms_conditions: TC_PRESETS[targetDocType] || ''
                    });

                    const sourceItems = enq.catalog_items || [];
                    if (sourceItems.length > 0) {
                        const inheritedItems = sourceItems.map((item, idx) => ({
                            id: 'inherited-' + idx + '-' + Date.now(),
                            item_id: item.id,
                            description: item.name,
                            details: item.specification || '',
                            quantity: 1,
                            unit_price: item.selling_price || 0,
                            amount: item.selling_price || 0,
                            tax_enabled: true,
                            tax_rate: 9,
                            uom: 'UNIT(S)'
                        }));
                        setLineItems(inheritedItems);
                    } else {
                        setLineItems([{ id: 'temp-' + Date.now(), description: '', quantity: 1, unit_price: 0, tax_rate: 9, amount: 0, uom: 'UNIT(S)' }]);
                    }
                    if (effectiveJobNo) {
                        fetchSuiteDocsPanel(effectiveJobNo);
                    }
                    setLoading(false);
                    return;
                }
            }

            // Standalone or Job-linked new document
            const effectiveJobNo = docTypeUpper === 'JOB' ? null : (jobNoParam || null);
            const newNo = await generateDocNumber(profile.company_id, targetDocType, false, null, effectiveJobNo);
            let defaultNotesVal = '';
            const packageDetailsTemplate = `
                <p><strong>Package Details</strong></p>
                <ul>
                    <li>Size of the Package : &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; mm (L) x &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; mm (B) x &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; mm (H)</li>
                    <li>Weight of the Package : &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; Kgs</li>
                    <li>Origin of spares : Singapore</li>
                    <li>Total No. of Packages: </li>
                    <li>Package Type (Carton / Wooden Crate / Pallet / Drum): </li>
                    <li>Package Qty: </li>
                    <li>Description of Contents: </li>
                </ul>
            `;
            if ((docTypeUpper === 'DELIVERY ORDER' || docTypeUpper === 'PACKING LIST')) {
                defaultNotesVal = packageDetailsTemplate;
            }

            // Fetch job context if jobNoParam or linkedJobId is provided
            let jobContext = null;
            if (jobNoParam || linkedJobId) {
                try {
                    let jobQuery = supabase.from('workflow_documents').select('*');
                    if (linkedJobId) {
                        jobQuery = jobQuery.eq('id', linkedJobId);
                    } else if (jobNoParam) {
                        jobQuery = jobQuery.eq('assigned_job_no', jobNoParam);
                    }
                    const { data: matchedJobs } = await jobQuery.limit(5);
                    if (matchedJobs && matchedJobs.length > 0) {
                        jobContext = matchedJobs.find(d => d.document_type === 'Job') || matchedJobs[0];
                    }
                } catch (e) {
                    console.warn('Could not load job context:', e);
                }
            }

            const initialData = buildInitialFormData(targetDocType, profile, defaultIssue, defaultExpiry);
            
            if (jobContext) {
                initialData.job_id = jobContext.id || linkedJobId || '';
                initialData.vessel_id = jobContext.vessel_id || '';
                initialData.vessel_name = jobContext.vessel_name || '';
                initialData.work_location_id = jobContext.work_location_id || '';
                initialData.location_name = jobContext.location_name || '';
                initialData.customer_ref = jobContext.customer_ref || '';
                
                if (targetDocType === 'Purchase Order') {
                    initialData.subject = jobContext.vessel_name 
                        ? `PO for Job ${jobNoParam || jobContext.assigned_job_no} (${jobContext.vessel_name})`
                        : `PO for Job ${jobNoParam || jobContext.assigned_job_no}`;
                } else {
                    initialData.partner_id = jobContext.partner_id || '';
                    initialData.contact_id = jobContext.contact_id || '';
                    initialData.subject = jobContext.subject || `Job ${jobNoParam || jobContext.assigned_job_no}`;
                }
            }

            setFormData({
                ...initialData,
                document_no: newNo,
                notes: defaultNotesVal || initialData.notes || '',
                assigned_job_no: docTypeUpper === 'JOB' ? newNo : (jobNoParam || (jobContext?.assigned_job_no || '')),
                terms_conditions: TC_PRESETS[targetDocType] || ''
            });

            setLineItems([{
                id: 'temp-' + Date.now(),
                description: '',
                quantity: 1,
                unit_price: 0,
                tax_rate: 9,
                amount: 0,
                uom: 'UNIT(S)'
            }]);

            if (jobNoParam) {
                fetchSuiteDocsPanel(jobNoParam);
            }
        } catch (err) {
            console.error('Error initializing new document:', err);
            toast.error('Failed to initialize new document: ' + err.message);
        } finally {
            setLoading(false);
        }
    };

    // Auto-fetch linked invoice for Credit Note whenever original invoice ID or no changes
    useEffect(() => {
        const isCN = resolveDocType(type) === 'Credit Note' || formData.document_type === 'Credit Note';
        if (!isCN) return;
        if (linkedInvoiceDoc && (linkedInvoiceDoc.id === formData.original_document_id || linkedInvoiceDoc.document_no === formData.original_invoice_no)) {
            return;
        }

        const fetchLinkedInv = async () => {
            try {
                let inv = null;
                if (formData.original_document_id) {
                    const { data } = await supabase
                        .from('workflow_documents')
                        .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                        .eq('id', formData.original_document_id)
                        .maybeSingle();
                    inv = data;
                }
                if (!inv && formData.original_invoice_no && profile?.company_id) {
                    const { data } = await supabase
                        .from('workflow_documents')
                        .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                        .eq('document_no', formData.original_invoice_no)
                        .eq('company_id', profile.company_id)
                        .maybeSingle();
                    inv = data;
                }
                if (!inv && formData.assigned_job_no && profile?.company_id) {
                    const { data } = await supabase
                        .from('workflow_documents')
                        .select('id, document_no, document_type, status, total_amount, subtotal, tax_amount, currency, issue_date')
                        .eq('assigned_job_no', formData.assigned_job_no)
                        .eq('company_id', profile.company_id)
                        .in('document_type', ['Tax Invoice', 'Proforma Invoice'])
                        .order('issue_date', { ascending: false })
                        .limit(1)
                        .maybeSingle();
                    inv = data;
                }
                if (inv) {
                    setLinkedInvoiceDoc(inv);
                }
            } catch (err) {
                console.error('Error fetching linked invoice for CN:', err);
            }
        };
        fetchLinkedInv();
    }, [formData.original_document_id, formData.original_invoice_no, formData.assigned_job_no, formData.document_type, type, profile?.company_id]);

    // Auto-calculate totals with 2-decimal precision
    useEffect(() => {
        const sub = lineItems.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
        const roundedSub = Math.round(sub * 100) / 100;
        
        // Calculate Discount
        let discAmt = 0;
        if (discountType === 'percent') {
            const dPct = parseFloat(formData.discount_percent) || 0;
            discAmt = roundedSub * (dPct / 100);
        } else {
            discAmt = parseFloat(formData.discount_amount) || 0;
        }
        const roundedDiscAmt = Math.round(discAmt * 100) / 100;
        
        const discountedSub = roundedSub - roundedDiscAmt;

        const tax = lineItems.reduce((acc, curr) => {
            if (curr.is_section || curr.is_note) return acc;
            if (curr.tax_enabled === false) return acc;
            const tRate = parseFloat(curr.tax_rate ?? 9) || 0;
            // Apply tax on discounted proportional amount
            const itemAmount = parseFloat(curr.amount) || 0;
            const itemWeight = roundedSub > 0 ? itemAmount / roundedSub : 0;
            const itemDiscountedAmount = itemAmount - (roundedDiscAmt * itemWeight);
            return acc + (itemDiscountedAmount * (tRate / 100));
        }, 0);
        
        const roundedTax = Math.round(tax * 100) / 100;
        const total = discountedSub + roundedTax;
        const roundedTotal = Math.round(total * 100) / 100;

        setFormData(prev => ({
            ...prev,
            subtotal: roundedSub,
            tax_amount: roundedTax,
            total_amount: roundedTotal,
            discount_amount: roundedDiscAmt
        }));
    }, [lineItems, formData.discount_percent, formData.discount_amount, discountType]);

    const applyBillingPercentageSplit = (percentVal) => {
        const factor = parseFloat(percentVal) / 100;
        if (isNaN(factor) || factor <= 0) return;

        setLineItems(prevItems => prevItems.map(item => {
            if (item.is_section || item.is_note) return item;
            const basePrice = item.full_unit_price !== undefined ? parseFloat(item.full_unit_price) : parseFloat(item.unit_price || 0);
            const newUnitPrice = Math.round(basePrice * factor * 100) / 100;
            const newAmount = Math.round((parseFloat(item.quantity) || 1) * newUnitPrice * 100) / 100;
            
            return {
                ...item,
                full_unit_price: basePrice,
                unit_price: newUnitPrice,
                amount: newAmount
            };
        }));
        
        toast.success(`Scaled line item prices to ${percentVal}% advance amount!`);
    };

    const restoreFullPrices = () => {
        setLineItems(prevItems => prevItems.map(item => {
            if (item.is_section || item.is_note) return item;
            if (item.full_unit_price !== undefined) {
                const origPrice = parseFloat(item.full_unit_price);
                const origAmount = Math.round((parseFloat(item.quantity) || 1) * origPrice * 100) / 100;
                return {
                    ...item,
                    unit_price: origPrice,
                    amount: origAmount
                };
            }
            return item;
        }));
        toast.success("Restored 100% full original line item prices!");
    };

    const handleHeaderChange = (e) => {
        const { name, value } = e.target;

        if (value === 'ADD_NEW') {
            if (name === 'partner_id') {
                window.open('/partners/new', '_blank');
            } else if (name === 'contact_id') {
                if (formData.partner_id) {
                    window.open(`/partners/${formData.partner_id}?action=add_contact`, '_blank');
                } else {
                    window.open('/partners/new', '_blank');
                }
            } else {
                setModal({ isOpen: true, type: name });
            }
            return;
        }

        if (name.startsWith('delivery_verification.')) {
            const field = name.split('.')[1];
            const val = field === 'po_value' ? (parseFloat(value) || 0) : value;
            setFormData(prev => ({
                ...prev,
                delivery_verification: {
                    ...(prev.delivery_verification || {}),
                    [field]: val
                }
            }));
            return;
        }

        setFormData(prev => {
            const next = { ...prev, [name]: value };
            if (name === 'issue_date') {
                next.expiry_date = calculateDueDateFromTerms(value, next.payment_terms);
            } else if (name === 'payment_terms') {
                next.expiry_date = calculateDueDateFromTerms(next.issue_date, value);
            } else if (name === 'partner_id') {
                const selectedP = partners.find(p => p.id === value);
                if (selectedP) {
                    const pTerms = selectedP.customerCreditTime && selectedP.customerCreditTime !== '0'
                        ? `${selectedP.customerCreditTime} Days`
                        : (selectedP.terms || selectedP.payment_terms || '');
                    if (pTerms) {
                        next.payment_terms = pTerms;
                        next.expiry_date = calculateDueDateFromTerms(next.issue_date, pTerms);
                    }
                }
            }
            return next;
        });

        if (name === 'currency') {
            if (value === 'SGD') {
                setFormData(prev => ({ ...prev, exchange_rate: 1.0 }));
            } else {
                (async () => {
                    setIsFetchingRate(true);
                    try {
                        const data = await getExchangeRateWithGemini(value, 'SGD');
                        if (data.rate) {
                            setFormData(prev => ({ ...prev, exchange_rate: data.rate }));
                        }
                    } catch (err) {
                        console.error('Failed to auto-fetch exchange rate:', err);
                    } finally {
                        setIsFetchingRate(false);
                    }
                })();
            }
        }
    };

    const handleEditorChange = (name, content) => {
        setFormData(prev => ({ ...prev, [name]: content }));
    };

    const handleAiFetchExchangeRate = async () => {
        if (formData.currency === 'SGD') return;
        setIsFetchingRate(true);
        try {
            const data = await getExchangeRateWithGemini(formData.currency, 'SGD');
            if (data.rate) {
                setFormData(prev => ({ ...prev, exchange_rate: data.rate }));
                alert(`AI found current rate: 1 ${formData.currency} = ${data.rate} SGD (Source: ${data.source || 'AI Search'})`);
            }
        } catch (err) {
            console.error(err);
            alert('Failed to fetch rate via AI. Please enter manually.');
        } finally {
            setIsFetchingRate(false);
        }
    };

    const handleEditMaster = (type) => {
        if (type === 'partner_id') {
            if (!formData.partner_id) return alert('Please select a customer/partner to edit first.');
            window.open(`/partners/${formData.partner_id}`, '_blank');
            return;
        }
        if (type === 'contact_id') {
            if (!formData.contact_id) return alert('Please select a contact person to edit first.');
            const currentContact = contacts.find(c => c.id === formData.contact_id);
            const targetPartnerId = currentContact?.partnerId || formData.partner_id;
            if (targetPartnerId) {
                window.open(`/partners/${targetPartnerId}?editContactId=${formData.contact_id}`, '_blank');
            } else {
                window.open('/partners', '_blank');
            }
            return;
        }

        let initialData = null;
        if (type === 'vessel_id') initialData = vessels.find(v => v.id === formData.vessel_id);
        else if (type === 'work_location_id') initialData = workLocations.find(l => l.id === formData.work_location_id);

        if (!initialData) return alert('Please select a record to edit first.');
        setModal({ isOpen: true, type, initialData });
    };

    const handleQuickAddSuccess = (data) => {
        const typeAdded = modal.type;
        setModal({ isOpen: false, type: null });

        // Refresh master data to include the new item(s)
        fetchMasterData();

        // Handle dual data from QuickPartnerContactDualAdd
        if (data && data.partner) {
            setPartners(prev => [data.partner, ...prev.filter(p => p.id !== data.partner.id)]);
            if (data.contact?.id) {
                setContacts(prev => [data.contact, ...prev.filter(c => c.id !== data.contact.id)]);
            }
            const partnerTerms = data.partner.customerCreditTime && data.partner.customerCreditTime !== '0'
                ? `${data.partner.customerCreditTime} Days`
                : (data.partner.terms || data.partner.payment_terms || '');
            setFormData(prev => {
                const nextTerms = partnerTerms || prev.payment_terms;
                return { 
                    ...prev, 
                    partner_id: data.partner.id, 
                    partners: data.partner,
                    contact_id: data.contact?.id || '',
                    contacts: data.contact || null,
                    payment_terms: nextTerms,
                    expiry_date: calculateDueDateFromTerms(prev.issue_date, nextTerms)
                };
            });
            return;
        }

        // Select the new item for single-add cases
        const newItem = data;
        if (typeAdded === 'partner_id') {
            const partnerTerms = newItem?.customerCreditTime && newItem.customerCreditTime !== '0'
                ? `${newItem.customerCreditTime} Days`
                : (newItem?.terms || newItem?.payment_terms || '');
            setFormData(prev => {
                const nextTerms = partnerTerms || prev.payment_terms;
                return { 
                    ...prev, 
                    partner_id: newItem.id, 
                    contact_id: '',
                    payment_terms: nextTerms,
                    expiry_date: calculateDueDateFromTerms(prev.issue_date, nextTerms)
                };
            });
        } else if (typeAdded === 'contact_id') {
            setFormData(prev => ({ ...prev, contact_id: newItem.id }));
        } else if (typeAdded === 'vessel_id') {
            setFormData(prev => ({ ...prev, vessel_id: newItem.id }));
        } else if (typeAdded === 'work_location_id') {
            setFormData(prev => ({ ...prev, work_location_id: newItem.id }));
        } else if (typeAdded === 'job_major') {
            setFormData(prev => ({
                ...prev,
                delivery_verification: {
                    ...(prev.delivery_verification || {}),
                    job_major: newItem.name
                }
            }));
            setJobMajorCategories(prev => {
                if (prev.some(c => c.name.toLowerCase() === newItem.name.toLowerCase())) return prev;
                return [...prev, newItem];
            });
        }
    };

    const updateLineItem = (index, field, value) => {
        const updated = [...lineItems];
        updated[index][field] = value;

        if (field === 'quantity' || field === 'unit_price') {
            const qty = parseFloat(updated[index].quantity) || 0;
            const price = parseFloat(updated[index].unit_price) || 0;
            updated[index].amount = Math.round(qty * price * 100) / 100;
        }

        setLineItems(updated);
    };

    const addLineItem = (type = 'item', imageUrl = '') => {
        const newItem = {
            id: 'temp-' + Date.now(),
            description: type === 'image' ? 'Attached Image Document' : '',
            quantity: type === 'item' ? 1 : 0,
            unit_price: 0,
            amount: 0,
            tax_enabled: true,
            tax_rate: 9,
            uom: 'UNIT(S)',
            is_section: type === 'section',
            is_note: type === 'note',
            is_image: type === 'image',
            image_url: imageUrl
        };
        setLineItems([...lineItems, newItem]);
    };

    const handleQuickImageAttach = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setSaving(true);
        try {
            const token = getStoredToken();
            const folderId = await ensureJobFolder();
            if (!folderId) throw new Error("Could not ensure Google Drive folder for document.");
            
            // Option B: upload directly to project root folder
            const attachmentsFolder = folderId;
            
            const result = await uploadFileToDrive(token, file, { folderId: attachmentsFolder });
            const fileUrl = `https://drive.google.com/file/d/${result.id}/view`;
            
            addLineItem('image', fileUrl);
        } catch (err) {
            console.error('Failed to attach quick image:', err);
            alert('Failed to attach image: ' + err.message);
        } finally {
            setSaving(false);
            e.target.value = ''; // Reset input
        }
    };

    const removeLineItem = (index) => {
        setLineItems(lineItems.filter((_, i) => i !== index));
    };

    const handleAddItemFromCatalog = (catalogItem) => {
        const newItem = {
            id: 'temp-' + Date.now(),
            item_id: catalogItem.id,
            description: catalogItem.name,
            details: catalogItem.specification || '',
            quantity: 1,
            unit_price: catalogItem.selling_price || 0,
            amount: catalogItem.selling_price || 0,
            tax_enabled: true,
            tax_rate: 9,
            uom: catalogItem.unit || catalogItem.uom || 'UNIT(S)'
        };
        // Add or replace the last empty line if it's empty
        if (lineItems.length > 0 && !lineItems[lineItems.length - 1].description) {
            const updated = [...lineItems];
            updated[updated.length - 1] = newItem;
            setLineItems(updated);
        } else {
            setLineItems([...lineItems, newItem]);
        }
    };

    const handleSelectCatalogItemForLine = (index, catalogItem) => {
        const updated = [...lineItems];
        if (!updated[index]) return;
        const currentQty = parseFloat(updated[index].quantity) || 1;
        const sellingPrice = parseFloat(catalogItem.selling_price) || 0;

        updated[index] = {
            ...updated[index],
            item_id: catalogItem.id,
            description: catalogItem.name || '',
            details: catalogItem.specification || updated[index].details || '',
            unit_price: sellingPrice,
            uom: catalogItem.unit || catalogItem.uom || updated[index].uom || 'UNIT(S)',
            amount: Math.round(currentQty * sellingPrice * 100) / 100
        };
        setLineItems(updated);
        setActiveSuggestRow(null);
        setHighlightedSuggestIndex(0);
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            // Deduplicate items proactively before saving
            const uniqueItems = [];
            const seen = new Set();
            lineItems.forEach(item => {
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
            setLineItems(uniqueItems);

            if (originalJobNo && formData.assigned_job_no && formData.assigned_job_no !== originalJobNo) {
                const confirmRename = confirm(`You are changing the Assigned Job Number from "${originalJobNo}" to "${formData.assigned_job_no}".\n\nThis will update all associated documents in this Job suite to remain linked and renamed under the new job number.\n\nDo you want to proceed?`);
                if (!confirmRename) {
                    setSaving(false);
                    return;
                }

                const oldSuffix = originalJobNo.includes('-') ? originalJobNo.substring(originalJobNo.indexOf('-') + 1) : originalJobNo;
                const newSuffix = formData.assigned_job_no.includes('-') ? formData.assigned_job_no.substring(formData.assigned_job_no.indexOf('-') + 1) : formData.assigned_job_no;

                // 1. Fetch all associated documents in the suite
                const { data: suiteDocs, error: fetchErr } = await supabase
                    .from('workflow_documents')
                    .select('id, document_no, document_type')
                    .eq('assigned_job_no', originalJobNo)
                    .eq('company_id', profile.company_id);
                
                if (fetchErr) {
                    throw new Error('Failed to fetch suite documents: ' + fetchErr.message);
                }

                // 2. Update all documents in the suite (renaming document_no and assigned_job_no)
                if (suiteDocs && suiteDocs.length > 0) {
                    for (const doc of suiteDocs) {
                        const newDocNo = doc.document_no.replace(oldSuffix, newSuffix);
                        const { error: renameError } = await supabase
                            .from('workflow_documents')
                            .update({ 
                                document_no: newDocNo,
                                assigned_job_no: formData.assigned_job_no 
                            })
                            .eq('id', doc.id);
                        if (renameError) {
                            console.error(`Failed to rename document ${doc.document_no}:`, renameError);
                        }
                    }
                }

                // 3. ALSO update the Job document itself (if not already handled in suiteDocs loop)
                const jobDocInSuite = suiteDocs?.some(d => d.document_no === originalJobNo && d.document_type === 'Job');
                if (!jobDocInSuite) {
                    const { error: jobRenameError } = await supabase
                        .from('workflow_documents')
                        .update({ 
                            document_no: formData.assigned_job_no,
                            assigned_job_no: formData.assigned_job_no
                        })
                        .eq('document_no', originalJobNo)
                        .eq('document_type', 'Job')
                        .eq('company_id', profile.company_id);

                    if (jobRenameError) {
                        console.error('Failed to rename Job document number:', jobRenameError);
                    }
                }

                // 4. Update the legacy jobs table job_no
                const { error: jobTableError } = await supabase
                    .from('jobs')
                    .update({ job_no: formData.assigned_job_no })
                    .eq('job_no', originalJobNo)
                    .eq('company_id', profile.company_id);
                if (jobTableError) {
                    console.error('Failed to update jobs table job_no:', jobTableError);
                }

                // 5. Rename Google Drive folder if linked, preserving customer/vessel names
                if (formData.drive_folder_id) {
                    const token = await getStoredToken();
                    if (token) {
                        try {
                            const driveGetRes = await fetch(`https://www.googleapis.com/drive/v3/files/${formData.drive_folder_id}?fields=name`, {
                                headers: { 'Authorization': 'Bearer ' + token }
                            });
                            const targetNo = formData.assigned_job_no || formData.document_no;
                            let newFolderName = targetNo;
                            if (driveGetRes.ok) {
                                const folderData = await driveGetRes.json();
                                const currentName = folderData.name;
                                if (originalJobNo && currentName.includes(originalJobNo)) {
                                    newFolderName = currentName.replace(originalJobNo, targetNo);
                                } else {
                                    newFolderName = currentName.replace(/(CEL|ARKIS|AIS|QTN|ENQ)-\d{4}-\d{4}[A-Z]?/, targetNo);
                                }
                            }
                            
                            const driveRenameRes = await fetch(`https://www.googleapis.com/drive/v3/files/${formData.drive_folder_id}`, {
                                method: 'PATCH',
                                headers: {
                                    'Authorization': 'Bearer ' + token,
                                    'Content-Type': 'application/json'
                                },
                                body: JSON.stringify({
                                    name: newFolderName
                                })
                            });
                            if (driveRenameRes.ok) {
                                console.log('Successfully renamed Google Drive folder to', newFolderName);
                            } else {
                                console.warn('Google Drive folder rename failed:', await driveRenameRes.text());
                            }
                        } catch (driveErr) {
                            console.error('Error renaming Google Drive folder:', driveErr);
                        }
                    }
                }

                // 6. Sync current editor state document_no if it was part of the suite rename
                if (formData.id) {
                    const currentDoc = suiteDocs?.find(d => d.id === formData.id);
                    if (currentDoc) {
                        const newCurrentDocNo = currentDoc.document_no.replace(oldSuffix, newSuffix);
                        setFormData(prev => ({ ...prev, document_no: newCurrentDocNo, assigned_job_no: formData.assigned_job_no }));
                        formData.document_no = newCurrentDocNo;
                    }
                } else if (formData.document_type === 'Job') {
                    setFormData(prev => ({ ...prev, document_no: formData.assigned_job_no }));
                    formData.document_no = formData.assigned_job_no;
                }
                
                setOriginalJobNo(formData.assigned_job_no);
            }

            const computedExpiry = calculateDueDateFromTerms(formData.issue_date, formData.payment_terms) || formData.expiry_date || formData.issue_date;

            const effectiveCompanyId = profile?.company_id || activeCompanyId || formData.company_id || '8431cd0b-7449-44a5-8213-2a8680d09ebe';

            // Synchronously compute subtotal, discount, tax, and total from uniqueItems so quick save/print never uses stale state
            const liveSub = uniqueItems.reduce((acc, curr) => {
                if (curr.is_section || curr.is_note) return acc;
                const qty = parseFloat(curr.quantity) || 0;
                const price = parseFloat(curr.unit_price) || 0;
                const amt = curr.amount !== undefined ? (parseFloat(curr.amount) || 0) : Math.round(qty * price * 100) / 100;
                return acc + amt;
            }, 0);
            const roundedSub = Math.round(liveSub * 100) / 100;

            let discAmt = 0;
            if (discountType === 'percent') {
                const dPct = parseFloat(formData.discount_percent) || 0;
                discAmt = roundedSub * (dPct / 100);
            } else {
                discAmt = parseFloat(formData.discount_amount) || 0;
            }
            const roundedDiscAmt = Math.round(discAmt * 100) / 100;
            const discountedSub = roundedSub - roundedDiscAmt;

            const liveTax = uniqueItems.reduce((acc, curr) => {
                if (curr.is_section || curr.is_note) return acc;
                if (curr.tax_enabled === false) return acc;
                const tRate = parseFloat(curr.tax_rate ?? 9) || 0;
                const qty = parseFloat(curr.quantity) || 0;
                const price = parseFloat(curr.unit_price) || 0;
                const itemAmount = curr.amount !== undefined ? (parseFloat(curr.amount) || 0) : Math.round(qty * price * 100) / 100;
                const itemWeight = roundedSub > 0 ? itemAmount / roundedSub : 0;
                const itemDiscountedAmount = itemAmount - (roundedDiscAmt * itemWeight);
                return acc + (itemDiscountedAmount * (tRate / 100));
            }, 0);
            const roundedTax = Math.round(liveTax * 100) / 100;
            const roundedTotal = Math.round((discountedSub + roundedTax) * 100) / 100;

            const dataToSave = { 
                ...formData, 
                subtotal: roundedSub,
                discount_amount: roundedDiscAmt,
                tax_amount: roundedTax,
                total_amount: roundedTotal,
                expiry_date: computedExpiry,
                company_id: effectiveCompanyId,
                zero_total: isZeroTotal,
                is_zero_total: isZeroTotal,
                delivery_verification: {
                    ...(formData.delivery_verification || {}),
                    zero_total: isZeroTotal,
                    is_zero_total: isZeroTotal
                }
            };
            
            const { data, error } = await saveWorkflowDocument(dataToSave, uniqueItems);
            if (error) throw error;

            // --- Amendment PDF: auto-generate for existing/new suite documents & quotations ---
            // Runs in background so the UI is not blocked
            const isSuiteDoc = data.is_job || [
                'Quotation', 'Order Acknowledgment', 'Delivery Order', 'Packing List',
                'Proforma Invoice', 'Tax Invoice', 'Certificate', 'Service Report', 'Credit Note'
            ].includes(data.document_type);

            if (isSuiteDoc) {
                (async () => {
                    try {
                        const token = getStoredToken();
                        if (!token) return; // Skip if not connected to Google

                        const rootId = await ensureJobFolder();
                        if (!rootId) return;
                        const worksuiteFolderId = await getOrCreateFolder(token, 'Worksuite', rootId);
                        const wFiles = await listFolderContent(token, worksuiteFolderId);

                        let maxVer = 0;
                        const prefixStr = `${data.document_no}_Amendment_v`;
                        if (Array.isArray(wFiles)) {
                            wFiles.forEach(f => {
                                if (f.name && f.name.startsWith(prefixStr) && f.name.endsWith('.pdf')) {
                                    const verPart = f.name.substring(prefixStr.length).replace('.pdf', '');
                                    const verNum = parseInt(verPart, 10);
                                    if (!isNaN(verNum) && verNum > maxVer) {
                                        maxVer = verNum;
                                    }
                                }
                            });
                        }
                        const nextVer = maxVer + 1;
                        const filename = `${data.document_no}_Amendment_v${nextVer}.pdf`;

                        console.log(`[Amendment] Generating versioned amendment PDF for ${data.document_no} as ${filename}...`);

                        const pdfBlob = await generateSleekPDF({
                            ...data,
                            items: uniqueItems,
                            partners: partners.find(p => p.id === data.partner_id),
                            vessels: vessels.find(v => v.id === data.vessel_id),
                            work_locations: workLocations.find(wl => wl.id === data.work_location_id),
                            contacts: contacts.find(c => c.id === data.contact_id)
                        }, settings, 'blob');

                        const uploadResult = await uploadFileToDrive(
                            token,
                            new File([pdfBlob], filename, { type: 'application/pdf' }),
                            { folderId: worksuiteFolderId }
                        );

                        const driveUrl = `https://drive.google.com/file/d/${uploadResult.id}/view`;

                        // Append the Drive URL to the document's attachment_urls
                        const existingUrls = Array.isArray(data.attachment_urls) ? data.attachment_urls : [];
                        await supabase
                            .from('workflow_documents')
                            .update({ attachment_urls: [...existingUrls, driveUrl] })
                            .eq('id', data.id);

                        toast.success(`Amendment PDF saved: ${filename}`, { duration: 4000 });
                        console.log('[Amendment] PDF uploaded to Drive:', driveUrl);
                    } catch (amendErr) {
                        console.warn('[Amendment] PDF generation failed (non-blocking):', amendErr.message);
                    }
                })();
            }

            // ─── Enquiry PDF Auto-Routing ─────────────────────────────────────────────
            // When a Quotation or Purchase Order has an enquiry_id, auto-save a copy
            // of the generated PDF to the Enquiry's Quote2Cust / Order2Supplier subfolder.
            // Runs in background — does NOT block the UI.
            const isEnquiryLinkedDoc = data.enquiry_id && (
                data.document_type === 'Quotation' ||
                data.document_type === 'Purchase Order'
            );

            if (isEnquiryLinkedDoc) {
                (async () => {
                    try {
                        const token = getStoredToken();
                        if (!token) {
                            console.log('[EnquiryPDF] No Drive token — skipping auto-route');
                            return;
                        }

                        // 1. Fetch the linked enquiry (for folder info)
                        const { data: enqData } = await supabase
                            .from('customer_enquiries')
                            .select('id, enquiry_no, customer_name, gdrive_folder_id, partners:customer_id(name)')
                            .eq('id', data.enquiry_id)
                            .maybeSingle();

                        if (!enqData) {
                            console.warn('[EnquiryPDF] Enquiry not found for ID:', data.enquiry_id);
                            return;
                        }

                        // 2. Generate PDF blob using the same sleek PDF engine
                        const now = new Date();
                        const filename = `${data.document_type.replace(/\s+/g, '_')}_${data.document_no}_${now.toISOString().slice(0, 10)}.pdf`;

                        const pdfBlob = await generateSleekPDF({
                            ...data,
                            items: uniqueItems,
                            partners: partners.find(p => p.id === data.partner_id),
                            vessels: vessels.find(v => v.id === data.vessel_id),
                            work_locations: workLocations.find(wl => wl.id === data.work_location_id)
                        }, settings, 'blob');

                        if (!pdfBlob) {
                            console.warn('[EnquiryPDF] PDF blob generation returned null');
                            return;
                        }

                        // 3. Route to correct subfolder
                        const rootFolderId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
                        const { routePdfToEnquiryFolder } = await import('../../lib/enquiryPdfService');
                        const result = await routePdfToEnquiryFolder({
                            pdfBlob,
                            filename,
                            enquiryId: data.enquiry_id,
                            documentType: data.document_type,
                            driveToken: token,
                            rootFolderId,
                            enquiry: enqData
                        });

                        if (result?.url) {
                            // 4. Save the Drive URL back to the workflow document
                            const existingUrls = Array.isArray(data.attachment_urls) ? data.attachment_urls : [];
                            if (!existingUrls.includes(result.url)) {
                                    await supabase
                                        .from('workflow_documents')
                                        .update({ attachment_urls: [...existingUrls, result.url] })
                                        .eq('id', data.id);
                            }
                            toast.success(
                                `📁 PDF saved to Enquiry ${enqData.enquiry_no} → ${result.subfolderName}`,
                                { duration: 5000, icon: '✅' }
                            );
                            console.log(`[EnquiryPDF] Routed to ${result.subfolderName}:`, result.url);
                        }
                    } catch (enqPdfErr) {
                        // Non-blocking — just log the error
                        console.warn('[EnquiryPDF] Auto-routing failed (non-blocking):', enqPdfErr.message);
                    }
                })();
            }

            if (isNew) {
                currentIdRef.current = data.id; // Update ref immediately for sequential async calls
                const returnTo = searchParams.get('return_to');
                const returnQuery = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : '';
                if (returnTo) {
                    toast.success('Document created! You can continue editing or return via the top-left Back arrow.', { duration: 5000 });
                }
                if (type.toLowerCase() === 'enquiry') {
                    navigate(`/workflows/enquiry/${data.id}${returnQuery}`, { replace: true });
                } else {
                    navigate(`/workflows/editor/${type}/${data.id}${returnQuery}`, { replace: true });
                }
            } else {
                setLastSavedTime(new Date().toISOString());
                if (autoSyncToCounterpart && pairedCounterpart) {
                    await handleSyncToCounterpart(pairedCounterpart, true);
                    toast.success(`Saved & synced with ${pairedCounterpart.document_no}!`);
                } else if (autoSyncToCounterpart && formData.document_type === 'Job') {
                    const invInSuite = (suiteDocs || []).find(d => d.document_type === 'Tax Invoice' && d.status !== 'Cancelled');
                    const doInSuite = (suiteDocs || []).find(d => d.document_type === 'Delivery Order' && d.status !== 'Cancelled');
                    if (invInSuite) await handleSyncToCounterpart(invInSuite, true);
                    if (doInSuite) await handleSyncToCounterpart(doInSuite, true);
                    if (invInSuite || doInSuite) {
                        toast.success('Job saved & synced with Suite INV / DO!');
                    } else {
                        toast.success('Saved successfully');
                    }
                } else {
                    toast.success('Saved successfully');
                }
                fetchDocument();
            }
            return data;
        } catch (err) {
            console.error(err);
            toast.error('Failed to save: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleRevision = async () => {
        if (isNew) return;
        if (!confirm('This will create a new draft revision of this document. Continue?')) return;
        setSaving(true);
        try {
            const { data } = await createDocumentRevision(id);
            if (type.toLowerCase() === 'enquiry') {
                navigate(`/workflows/enquiry/${data.id}`);
            } else {
                navigate(`/workflows/editor/${type}/${data.id}`);
            }
        } catch (err) {
            console.error(err);
            alert('Failed to create revision');
        } finally {
            setSaving(false);
        }
    };

    const handleDuplicateCurrentDoc = async () => {
        if (isNew) {
            toast.error('Please save this document first before duplicating.');
            return;
        }
        const docName = formData.document_type || 'Document';
        const docNo = formData.document_no || '';
        if (!window.confirm(
            `Duplicate "${docName} ${docNo}"?\n\nA new draft copy will be created with all line items, rates, and customer details cloned under a new document number.`
        )) return;

        setSaving(true);
        const toastId = toast.loading(`Duplicating ${docNo || docName}...`);
        try {
            const activeId = id || currentIdRef.current;
            const targetJobNo = formData.assigned_job_no || (formData.is_job ? null : (formData.document_no || null));
            const { data: newDoc, error } = await duplicateWorkflowDocument(activeId, {
                assigned_job_no: targetJobNo
            });
            if (error) throw error;
            toast.success(`Successfully duplicated! New document ${newDoc.document_no} created.`, { id: toastId });
            const urlSlug = (newDoc.document_type || type).toLowerCase().replace(/\s+/g, '-');
            navigate(`/workflows/editor/${urlSlug}/${newDoc.id}`);
        } catch (err) {
            console.error('Failed to duplicate document:', err);
            toast.error('Failed to duplicate document: ' + (err.message || 'Unknown error'), { id: toastId });
        } finally {
            setSaving(false);
        }
    };

    const handleConvertToJob = async () => {
        // Save first to ensure all current edits are captured
        setSaving(true);
        try {
            const saved = await handleSave();
            const activeId = saved?.id || currentIdRef.current;
            setPoModal({ isOpen: true, activeSourceId: activeId });
        } catch (err) {
            console.error('Failed to save before conversion:', err);
            alert('Please save the document successfully before converting to job.');
        } finally {
            setSaving(false);
        }
    };

    const confirmJobConversion = async (poData, options) => {
        setSaving(true);
        try {
            const sourceId = poModal.activeSourceId || currentIdRef.current;
            let result;
            if (poModal.isFromInvoice) {
                result = await convertInvoiceToJob(sourceId, poData);
            } else {
                result = await convertQuotationToJob(sourceId, poData, options);
            }
            const { jobNo, jobId } = result || {};
            
            // Provision Drive folder and migrate files if Google API is connected
            if (isTokenValid()) {
                try {
                    const accessToken = localStorage.getItem('google_access_token');
                    if (accessToken) {
                        const currentYear = new Date(formData.issue_date || new Date()).getFullYear().toString();
                        const rootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
                        const projName = getProjectFolderName();
                        const projectFolderId = await provisionFullProjectStructure(accessToken, rootId, currentYear, projName);

                        // Save folder ID to the newly created Job document
                        await supabase.from('workflow_documents').update({ 
                            drive_folder_id: projectFolderId
                        }).eq('document_no', jobNo);

                        // If PO file is uploaded, upload it to Drive
                        if (poFile) {
                            const uploadResult = await uploadFileToDrive(accessToken, poFile, { folderId: projectFolderId });
                            const poUrl = `https://drive.google.com/file/d/${uploadResult.id}/view`;

                            // Update all documents associated with this job with the attachment URL
                            await supabase.from('workflow_documents').update({ 
                                customer_po_attachment_url: poUrl,
                                attachment_urls: [poUrl]
                            }).eq('assigned_job_no', jobNo);
                        }

                        // Migrate Enquiry files if enquiry_id is linked
                        const targetEnquiryId = formData?.enquiry_id || poModal?.activeEnquiryId;
                        if (targetEnquiryId) {
                            const { data: enqData } = await supabase
                                .from('customer_enquiries')
                                .select('gdrive_folder_id')
                                .eq('id', targetEnquiryId)
                                .maybeSingle();

                            if (enqData?.gdrive_folder_id) {
                                const { migrateEnquiryFilesToJob } = await import('../../lib/driveService');
                                await migrateEnquiryFilesToJob(accessToken, enqData.gdrive_folder_id, projectFolderId);
                            }
                        }
                    }
                } catch (driveErr) {
                    console.error("Google Drive setup/migration failed:", driveErr);
                    // Non-blocking error for main conversion
                }
            }

            toast.success(`Job ${jobNo} created successfully with all associated documents!`);
            setPoModal({ isOpen: false });
            setPoFile(null);
            await fetchDocument(); // Refresh to show job info

            // Prompt user to immediately open the new Job
            if (window.confirm(`🎉 Job ${jobNo} created successfully!\n\nWould you like to open the new Job now?`)) {
                if (jobId) {
                    navigate(`/workflows/editor/job/${jobId}`);
                } else {
                    navigate(`/workflows/jobs-dashboard?search=${encodeURIComponent(jobNo)}`);
                }
            }
        } catch (err) {
            console.error(err);
            toast.error('Failed to convert to job: ' + (err.message || 'Unknown error'));
        } finally {
            setSaving(false);
        }
    };

    const handleGoToJob = async () => {
        const targetJobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
        if (!targetJobNo) {
            toast.error('No linked job number found.');
            return;
        }

        // 1. Check if master Job document exists in suite
        let masterDoc = (workflowDocs || []).find(d => d.document_type === 'Job');
        
        // 2. If not found in memory, query from supabase
        if (!masterDoc) {
            try {
                const { data } = await supabase
                    .from('workflow_documents')
                    .select('id, document_no, document_type')
                    .eq('company_id', profile?.company_id)
                    .eq('document_type', 'Job')
                    .eq('assigned_job_no', targetJobNo)
                    .maybeSingle();
                if (data) {
                    masterDoc = data;
                }
            } catch (err) {
                console.error("Error fetching master job doc:", err);
            }
        }

        if (masterDoc?.id) {
            navigate(`/workflows/editor/job/${masterDoc.id}`);
        } else {
            navigate(`/workflows/jobs-dashboard?search=${encodeURIComponent(targetJobNo)}`);
        }
    };

    const handleConvertToTaxInvoice = async () => {
        if (isNew) return;
        if (!window.confirm('Convert this Proforma Invoice to a Tax Invoice?')) return;
        
        setSaving(true);
        try {
            const activeId = currentIdRef.current;
            const savedInv = await convertProformaToTaxInvoice(activeId);
            toast.success(`Tax Invoice ${savedInv.document_no} created successfully!`);
            navigate(`/workflows/editor/tax-invoice/${savedInv.id}`);
        } catch (err) {
            console.error(err);
            toast.error('Failed to convert to Tax Invoice: ' + (err.message || 'Unknown error'));
        } finally {
            setSaving(false);
        }
    };

    const handleGenerateAssociatedDoc = async (targetType) => {
        const jobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
        if (isNew || !jobNo) return;

        if (targetType === 'Credit Note') {
            if (formData.document_type === 'Tax Invoice') {
                navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jobNo)}&source_id=${id}`);
                return;
            }
            const invoiceDocs = suiteDocs.filter(d => d.document_type === 'Tax Invoice');
            if (invoiceDocs.length === 1) {
                navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jobNo)}&source_id=${invoiceDocs[0].id}`);
                return;
            }
            if (invoiceDocs.length > 1) {
                setCreditNotePickerModal({ isOpen: true, invoices: invoiceDocs, jobNo: jobNo });
                return;
            }
            navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jobNo)}`);
            return;
        }
        
        setSaving(true);
        try {
            const activeId = currentIdRef.current;
            // 1. Generate Next Number for Target Type based on Job Number
            const effectiveJobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : jobNo);
            const parts = (effectiveJobNo || '').split('-');
            const jobPrefix = parts[0];
            const jobNoPart = parts.slice(1).join('-');
            const prefixMap = {
                'Order Acknowledgment': 'ORA',
                'Delivery Order': 'DO',
                'Packing List': 'PKL',
                'Proforma Invoice': 'PRO',
                'Tax Invoice': 'INV',
                'Credit Note': 'CN',
                'Certificate': 'CERT',
                'Service Report': 'SR'
            };
            const basePrefix = prefixMap[targetType] || 'DOC';
            const docPrefix = (jobPrefix !== 'CEL') ? `${jobPrefix}-` : '';
            const prefix = `${docPrefix}${basePrefix}`;
            const nextNo = `${prefix}-${jobNoPart}`;

            // 2. Check if already exists by document_no or by assigned_job_no + document_type
            const { supabase } = await import('../../lib/supabase');
            const { data: existingDocs } = await supabase
                .from('workflow_documents')
                .select('id, document_no, document_type, updated_at')
                .or(`document_no.eq.${nextNo},and(assigned_job_no.eq.${effectiveJobNo},document_type.eq.${targetType})`)
                .neq('status', 'Cancelled')
                .order('updated_at', { ascending: false });

            const existingDoc = existingDocs?.[0];
            if (existingDoc) {
                const choice = window.confirm(
                    `${targetType} (${existingDoc.document_no}) already exists for Job ${effectiveJobNo}!\n\n` +
                    `Click OK to OPEN and edit the existing document.\n` +
                    `Click Cancel to abort and prevent creating an unneeded duplicate copy.`
                );
                if (choice) {
                    const slug = targetType.toLowerCase().replace(/ /g, '-');
                    if (slug === 'enquiry') {
                        navigate(`/workflows/enquiry/${existingDoc.id}`);
                    } else {
                        navigate(`/workflows/editor/${slug}/${existingDoc.id}`);
                    }
                }
                setSaving(false);
                return;
            }

            // 3. Prepare Header
            const newIssueDate = new Date().toISOString().split('T')[0];
            const targetTerms = formData.payment_terms || (targetType === 'Tax Invoice' ? 'COD' : '30 Days');
            const newDocData = {
                ...formData,
                id: undefined,
                document_type: targetType,
                document_no: nextNo,
                status: 'Draft',
                issue_date: newIssueDate,
                expiry_date: calculateDueDateFromTerms(newIssueDate, targetTerms),
                payment_terms: targetTerms,
                assigned_job_no: effectiveJobNo,
                is_job: false,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };

            // 4. Save Document
            const { data: savedDoc, error } = await saveWorkflowDocument(newDocData, lineItems);
            if (error) throw error;

            toast.success(`${targetType} ${savedDoc.document_no} generated! Navigating to ${targetType} list...`);

            // Navigate to the Workflow list filtered by the new document type
            // (No automatic Drive folder creation — user can save/archive manually from the list)
            navigate(`/workflows?type=${encodeURIComponent(targetType)}`);

        } catch (err) {
            console.error(err);
            toast.error('Failed to generate document: ' + err.message);
        } finally {
            setSaving(false);
        }
    };
    
    const handleRevertJobToQuotation = async () => {
        if (isNew || !formData.assigned_job_no) return;
        if (!window.confirm(`Are you sure you want to revert this Job Suite back to a Quotation? \n\nThis will DELETE all associated suite documents (CEL, ORA, DO, etc.) and restore the original Quotation to Draft status.`)) return;

        setSaving(true);
        try {
            await revertJobToQuotation(formData.assigned_job_no);
            alert('Job reverted successfully. Navigating to Quotation...');
            navigate('/workflows?type=Quotation');
        } catch (err) {
            console.error(err);
            alert('Failed to revert job: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleRevertQuotationToEnquiry = async () => {
        if (isNew) return;
        if (!window.confirm('Are you sure you want to revert this Quotation back to an Enquiry? \n\nThis will DELETE the current Quotation and create a new draft Enquiry.')) return;

        setSaving(true);
        try {
            const savedEnq = await revertQuotationToEnquiry(id);
            alert(`Quotation reverted successfully. New Enquiry: ${savedEnq.document_no}`);
            navigate(`/workflows/enquiry/${savedEnq.id}`);
        } catch (err) {
            console.error(err);
            alert('Failed to revert quotation: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleReversePayment = async () => {
        if (isNew) return;
        if (!window.confirm('Are you sure you want to reverse/void this payment? \n\nThis will DELETE this payment document record and restore the outstanding balance of any associated invoice(s).')) return;

        setSaving(true);
        try {
            const { error } = await deleteWorkflowDocument(id);
            if (error) throw error;
            alert('Payment reversed successfully.');
            navigate('/workflows?type=Payment Received');
        } catch (err) {
            console.error(err);
            alert('Failed to reverse payment: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleConvertInvoiceToJob = async () => {
        if (isNew) return;
        setSaving(true);
        try {
            const saved = await handleSave();
            const activeId = saved?.id || currentIdRef.current;
            setPoModal({ isOpen: true, activeSourceId: activeId, isFromInvoice: true });
        } catch (err) {
            console.error(err);
            alert('Failed to save before conversion.');
        } finally {
            setSaving(false);
        }
    };

    const handleConvertJobToJobSuite = async () => {
        if (isNew) return;
        setSaving(true);
        try {
            const saved = await handleSave();
            const activeId = saved?.id || currentIdRef.current;
            
            const updatedDoc = {
                ...formData,
                is_job: true,
                assigned_job_no: formData.document_no,
                status: 'Confirmed'
            };

            const { data, error } = await saveWorkflowDocument(updatedDoc, lineItems);
            if (error) throw error;

            toast.success('Successfully converted to Job Suite!');
            
            const token = getStoredToken();
            if (token) {
                try {
                    console.log('Archiving Job Suite to Drive...');
                    const pdfBlob = await generateSleekPDF({
                        ...data,
                        items: lineItems,
                        partners: partners.find(p => p.id === data.partner_id),
                        vessels: vessels.find(v => v.id === data.vessel_id),
                        work_locations: workLocations.find(wl => wl.id === data.work_location_id)
                    }, settings, 'blob');

                    const rootId = await ensureJobFolder();
                    const stageFolder = await getOrCreateFolder(token, 'Worksuite', rootId);
                    
                    const filename = `${getDocumentDisplayName(data)}.pdf`;
                    await uploadFileToDrive(token, new File([pdfBlob], filename, { type: 'application/pdf' }), { folderId: stageFolder });
                } catch (archiveErr) {
                    console.warn('Auto-archive failed:', archiveErr);
                }
            }

            fetchDocument();
        } catch (err) {
            console.error(err);
            toast.error('Failed to convert to Job Suite: ' + err.message);
        } finally {
            setSaving(false);
        }
    };


    const handlePrint = async () => {
        if (isNew) {
            alert('Please Save the document first to preview and print.');
            return;
        }
        // Open print window synchronously on user gesture to prevent browser popup blockers
        const printWin = window.open('about:blank', '_blank');
        if (printWin) {
            printWin.document.write('<div style="font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;color:#334155;font-weight:600;">Saving latest changes & preparing document for printing...</div>');
        }
        setSaving(true);
        let savedDoc = null;
        try {
            savedDoc = await handleSave();
        } catch (e) {
            console.warn('Auto-save prior to print warning:', e);
        } finally {
            setSaving(false);
        }
        const targetId = savedDoc?.id || id || currentIdRef.current;
        const targetUrl = `/workflows/print/${targetId}?showSignature=${showSignature}&zeroTotal=${isZeroTotal}&t=${Date.now()}`;
        if (printWin && !printWin.closed) {
            printWin.location.href = targetUrl;
        } else {
            navigate(targetUrl);
        }
    };

    const handlePrintInvAndDo = async () => {
        if (isNew) {
            alert('Please Save the current document first before printing.');
            return;
        }

        const jobNo = formData.assigned_job_no || ((formData.is_job || formData.document_type === 'Job') ? formData.document_no : null);
        if (!jobNo) {
            toast.error('No Job Number assigned to this document.');
            return;
        }

        // Open print window synchronously on user click to prevent browser popup blocker after async saves
        const printWin = window.open('about:blank', '_blank');
        if (printWin) {
            printWin.document.write('<div style="font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;color:#334155;font-weight:600;">Preparing latest Tax Invoice & Delivery Order for printing...</div>');
        }

        setSaving(true);
        const toastId = toast.loading('Saving and syncing latest Tax Invoice & Delivery Order...');
        try {
            // 1. Persist current edits first so database has latest data
            const savedCurrent = await handleSave();
            const currentDocId = savedCurrent?.id || id || currentIdRef.current;

            // 2. Find both Tax Invoice and Delivery Order for this job ordered by latest updated
            const { supabase } = await import('../../lib/supabase');
            const { data: docs, error: fetchErr } = await supabase
                .from('workflow_documents')
                .select('id, document_type, document_no, status, updated_at')
                .or(`assigned_job_no.eq.${jobNo},document_no.eq.${jobNo}`)
                .neq('status', 'Cancelled')
                .order('updated_at', { ascending: false });

            if (fetchErr) throw fetchErr;

            let invDoc = docs?.find(d => d.document_type === 'Tax Invoice');
            let doDoc = docs?.find(d => d.document_type === 'Delivery Order');

            // Prioritize current document if it is Tax Invoice or Delivery Order
            if (formData.document_type === 'Tax Invoice') {
                invDoc = { id: currentDocId, document_no: formData.document_no };
            }
            if (formData.document_type === 'Delivery Order') {
                doDoc = { id: currentDocId, document_no: formData.document_no };
            }

            // 3. If Tax Invoice is missing, auto-generate it from this Job suite
            if (!invDoc) {
                const parts = jobNo.split('-');
                const jobPrefix = parts[0];
                const jobNoPart = parts.slice(1).join('-');
                const docPrefix = (jobPrefix !== 'CEL') ? `${jobPrefix}-` : '';
                const nextInvNo = `${docPrefix}INV-${jobNoPart}`;

                const newInvData = {
                    ...formData,
                    id: undefined,
                    document_type: 'Tax Invoice',
                    document_no: nextInvNo,
                    assigned_job_no: jobNo,
                    status: 'Draft',
                    issue_date: new Date().toISOString().split('T')[0],
                    is_job: true,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                };

                const { data: savedInv, error: invErr } = await saveWorkflowDocument(newInvData, lineItems);
                if (invErr) throw invErr;
                invDoc = savedInv;
                toast.success(`Generated Tax Invoice (${savedInv.document_no})!`);
            }

            // 4. If Delivery Order is missing, auto-generate it from this Job suite
            if (!doDoc) {
                const parts = jobNo.split('-');
                const jobPrefix = parts[0];
                const jobNoPart = parts.slice(1).join('-');
                const docPrefix = (jobPrefix !== 'CEL') ? `${jobPrefix}-` : '';
                const nextDoNo = `${docPrefix}DO-${jobNoPart}`;

                const newDoData = {
                    ...formData,
                    id: undefined,
                    document_type: 'Delivery Order',
                    document_no: nextDoNo,
                    assigned_job_no: jobNo,
                    status: 'Draft',
                    issue_date: new Date().toISOString().split('T')[0],
                    is_job: true,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                };

                const { data: savedDo, error: doErr } = await saveWorkflowDocument(newDoData, lineItems);
                if (doErr) throw doErr;
                doDoc = savedDo;
                toast.success(`Generated Delivery Order (${savedDo.document_no})!`);
            }

            // 5. MANDATORY SYNC: Both Tax Invoice and Delivery Order must be fully synced with latest edits before printing
            if (invDoc && doDoc) {
                if (formData.document_type === 'Tax Invoice') {
                    await handleSyncToCounterpart(doDoc, true);
                } else if (formData.document_type === 'Delivery Order') {
                    await handleSyncToCounterpart(invDoc, true);
                } else if (formData.document_type === 'Job' || formData.is_job) {
                    await handleSyncToCounterpart(invDoc, true);
                    await handleSyncToCounterpart(doDoc, true);
                }
            }

            toast.dismiss(toastId);
            toast.success('Latest Tax Invoice and Delivery Order saved & synced!');

            // 6. Open continuous print with latest verified IDs
            if (invDoc && doDoc) {
                const printUrl = `/workflows/print/${invDoc.id}?secondaryId=${doDoc.id}&combo=inv_do&showSignature=${showSignature}&zeroTotal=${isZeroTotal}`;
                if (printWin && !printWin.closed) {
                    printWin.location.href = printUrl;
                } else {
                    navigate(printUrl);
                }
            } else if (printWin && !printWin.closed) {
                printWin.close();
            }
        } catch (err) {
            if (printWin && !printWin.closed) {
                printWin.close();
            }
            toast.dismiss(toastId);
            console.error('Error opening continuous print:', err);
            toast.error('Failed to open continuous print: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleAnnotate = async () => {
        if (isNew) {
            alert('Please Save the document first to sign and annotate.');
            return;
        }
        setSaving(true);
        try {
            console.log('Generating PDF for annotation...');
            const pdfBlob = await generateSleekPDF({
                ...formData,
                items: lineItems,
                partners: partners.find(p => p.id === formData.partner_id),
                vessels: vessels.find(v => v.id === formData.vessel_id),
                work_locations: workLocations.find(wl => wl.id === formData.work_location_id)
            }, settings, 'blob');
            
            // Convert Blob to File so it can be passed via state
            const pdfFile = new File([pdfBlob], `${formData.document_no || 'Document'}.pdf`, { type: 'application/pdf' });
            
            // Navigate to the converter/editor tool with the PDF file
            navigate('/tools/converter', { state: { pdfFile } });
        } catch (err) {
            console.error('Annotation PDF generation failed:', err);
            alert('Failed to generate PDF for annotation. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const handleEmail = async () => {
        const partner = partners.find(p => p.id === formData.partner_id);
        const contact = contacts.find(c => c.id === formData.contact_id);

        const recipient = contact?.email || partner?.email1 || '';
        const subjectLine = getDocumentDisplayName();

        // Build items list for email body
        let itemsContent = "";
        if (lineItems.length > 0) {
            itemsContent = "\n\nQUOTATION DETAILS:\n" +
                "--------------------------------------------------\n" +
                "Description".padEnd(30) + "Qty".padStart(8) + "Total".padStart(12) + "\n" +
                "--------------------------------------------------\n";

            lineItems.forEach(item => {
                if (item.is_section) {
                    itemsContent += `\n[ ${item.description.toUpperCase()} ]\n`;
                } else if (item.is_note) {
                    itemsContent += `Note: ${item.description}\n`;
                } else {
                    const desc = (item.description || "").substring(0, 28).padEnd(30);
                    const qty = (item.quantity?.toString() || "0").padStart(8);
                    const amount = (parseFloat(item.amount || 0).toFixed(2)).padStart(12);
                    itemsContent += `${desc}${qty}${amount}\n`;
                }
            });

            itemsContent += "--------------------------------------------------\n";
            if (isZeroTotal) {
                itemsContent += `TOTAL: ${formData.currency} 0.00 (Customer to Pick Services)\n`;
            } else {
                itemsContent += `TOTAL: ${formData.currency} ${(formData.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 }).padStart(10)}\n`;
            }
            itemsContent += "--------------------------------------------------\n";
        }

        const effectiveSalesperson = (isAnithaType && (formData.salesperson_name === 'N.R.KUMAR' || formData.salesperson_name === 'KUMAR' || !formData.salesperson_name)) ? 'ANITHA (Ms)' : (formData.salesperson_name || 'CEL-RON Team');
        const effectiveEmail = (isAnithaType && (formData.salesperson_email === 'sales@celron.net' || formData.salesperson_email === 'kumar@celron.net' || !formData.salesperson_email)) ? 'accounts@celron.net' : (formData.salesperson_email || 'sales@celron.net');
        const effectivePhone = (isAnithaType && (formData.salesperson_phone === '+65 97686891' || formData.salesperson_phone === '+65 81962270' || !formData.salesperson_phone)) ? '+6581962270' : (formData.salesperson_phone || '+6581962270');

        const defaultAddress = '10, Jln, Besar, "Sim Lim Tower", #03-05, Singapore 208787';
        const webInfo = isAnithaType ? '\nweb: www.celron.net / www.celron.shop' : '';
        let footer = `\n\nBest Regards,\n\n${effectiveSalesperson}\n${settings?.company_name || 'CELRON ENTERPRISES PTE LTD'}\n${settings?.address || defaultAddress}\nEmail: ${effectiveEmail} | Tel: ${effectivePhone}${webInfo}`;
        if (effectiveSalesperson.toUpperCase().includes('ANITHA')) {
            footer = `\n\nBest Regards,\n\nANITHA HP:+65 81962270\nCELRON ENTERPRISES PTE LTD\n10, Jln, Besar, " Sim Lim Tower" #03-05, Singapore 208787\nEmail: accounts@celron.net | Tel: +6591090347\nweb: www.celron.net / www.celron.shop`;
        }

        const effectiveType = (formData.document_type === 'Quotation' && (formData.document_no || '').startsWith('ORA')) ? 'Order Acknowledgment' : formData.document_type;
        const body = `Dear ${contact?.name || 'Customer'},\n\nPlease find attached the ${effectiveType} (${formData.document_no}) for your review.${itemsContent}${footer}`;

        // ---- Smart CC Logic ----------------------------------------------------
        let suggestedCc = [];
        const selectedPartnerForCc = partners.find(p => p.id === formData.partner_id);
        const selectedPartnerNameForCc = selectedPartnerForCc?.name;
        const partnerContacts = contacts.filter(c => {
            if (c.partnerId === formData.partner_id) return true;
            if (selectedPartnerNameForCc) {
                const contactPartner = partners.find(p => p.id === c.partnerId);
                return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === selectedPartnerNameForCc.trim().toLowerCase();
            }
            return false;
        });
        
        // Match department to document type
        const docTypeLower = (formData.document_type || '').toLowerCase();
        let targetDepts = [];
        if (docTypeLower.includes('invoice') || docTypeLower.includes('statement')) targetDepts = ['account', 'finance', 'ap', 'payment'];
        if (docTypeLower.includes('order') && docTypeLower.includes('purchase')) targetDepts = ['purchas', 'procur'];
        if (docTypeLower.includes('delivery') || docTypeLower.includes('packing')) targetDepts = ['logist', 'operat', 'warehouse'];

        if (targetDepts.length > 0) {
            const matches = partnerContacts.filter(c => 
                targetDepts.some(dept => (c.department || '').toLowerCase().includes(dept))
            );
            suggestedCc = matches.map(c => c.email).filter(e => e && e !== recipient);
        }

        // Also add partner's secondary email if not already recipient
        if (partner?.email2 && partner.email2 !== recipient && !suggestedCc.includes(partner.email2)) {
            suggestedCc.push(partner.email2);
        }

        setCustomVisibleContacts([]);
        setCustomOfficeContacts([]);
        setCompanySearch('');
        setOfficeSearch('');
        setShowCompanyDropdown(false);
        setShowOfficeDropdown(false);

        // --- Auto-generate Quotation/Document PDF file for Email Attachment ---
        console.log(`Auto-generating PDF attachment for ${formData.document_no || 'Quotation'}...`);
        let docPdfFile = null;
        const toastId = toast.loading('Generating latest PDF for email preview...');
        try {
            const pdfBlob = await generateSleekPDF({
                ...formData,
                zero_total: isZeroTotal,
                is_zero_total: isZeroTotal,
                delivery_verification: {
                    ...(formData.delivery_verification || {}),
                    zero_total: isZeroTotal,
                    is_zero_total: isZeroTotal
                },
                items: lineItems,
                partners: partners.find(p => p.id === formData.partner_id),
                vessels: vessels.find(v => v.id === formData.vessel_id),
                work_locations: workLocations.find(wl => wl.id === formData.work_location_id),
                contacts: contacts.find(c => c.id === formData.contact_id)
            }, settings, 'blob');

            if (pdfBlob) {
                const docName = `${(formData.document_type || 'Quotation').replace(/\s+/g, '_')}_${formData.document_no || 'Draft'}.pdf`;
                docPdfFile = new File([pdfBlob], docName, { type: 'application/pdf' });
            }
        } catch (pdfErr) {
            console.error('[handleEmail] PDF auto-generation error:', pdfErr);
        } finally {
            toast.dismiss(toastId);
        }

        setEmailPreview({ 
            to: recipient, 
            cc: 'accounts@celron.net; acct.celron.sg@gmail.com', 
            bcc: 'celron.simlim0305@gmail.com', 
            subject: subjectLine, 
            body, 
            attachments: docPdfFile ? [docPdfFile] : [] 
        });
        fetchDriveAttachments();
    };

    const attachDocumentFromSuite = async (doc) => {
        if (saving) return;
        setSaving(true);
        try {
            const filename = `${doc.document_type}_${doc.document_no}.pdf`;
            
            // If already attached, skip
            if (emailPreview.attachments?.find(a => a.name === filename)) {
                alert('Already attached.');
                return;
            }

            console.log(`Attaching ${doc.document_no} to email...`);
            
            // Always generate suite document PDFs on-the-fly to guarantee high-fidelity,
            // non-blank, and 100% up-to-date rendering (applying offscreen coordinates and page-break fixes).
            let fileBlob = null;
            
            console.log(`Generating high-fidelity PDF for ${doc.document_no} on-the-fly...`);
            const { data: fullDoc, error } = await getWorkflowDocumentById(doc.id);
            if (error) throw error;
            if (!fullDoc) throw new Error("Document data not found in database.");
            
            fileBlob = await generateSleekPDF({
                ...fullDoc,
                items: fullDoc.items || [],
                partners: fullDoc.partners || partners.find(p => p.id === fullDoc.partner_id),
                vessels: fullDoc.vessels || vessels.find(v => v.id === fullDoc.vessel_id),
                work_locations: fullDoc.work_locations || workLocations.find(wl => wl.id === fullDoc.work_location_id)
            }, settings, 'blob');

            const file = new File([fileBlob], filename, { type: 'application/pdf' });
            setEmailPreview(prev => ({
                ...prev,
                attachments: [...(prev.attachments || []), file]
            }));
            
        } catch (err) {
            console.error('Failed to attach document:', err);
            alert('Failed to attach: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const attachGalleryFile = async (fileInfo) => {
        if (saving) return;
        setSaving(true);
        try {
            const token = getStoredToken();
            const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileInfo.id}?alt=media`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const blob = await response.blob();
            const file = new File([blob], fileInfo.name, { type: fileInfo.mimeType });
            
            setEmailPreview(prev => ({
                ...prev,
                attachments: [...(prev.attachments || []), file]
            }));
        } catch (err) {
            console.error('Failed to attach gallery photo:', err);
            alert('Failed to attach photo');
        } finally {
            setSaving(false);
        }
    };

    const handleWhatsApp = async () => {
        if (isNew) {
            alert('Please Save the document first to share.');
            return;
        }
        setWhatsappShareModal({ isOpen: true });
    };

    const handleNextFloat = async (index, suppliersList = null, sourceDocId = null) => {
        const list = suppliersList || floatingProcess.suppliers;
        const activeSourceId = sourceDocId || currentIdRef.current;
        const suppId = list[index];
        if (!suppId) return;

        setSaving(true);
        try {
            // 1. Create the RFQ document (Duplicate current enquiry)
            // We pass the supplier ID to override the partner
            const { data: newDoc, error } = await duplicateWorkflowDocument(activeSourceId, { 
                partner_id: suppId, 
                status: 'Draft',
                document_type: 'Enquiry' 
            });
            
            if (error) throw error;

            // 2. Prepare the email preview for THIS supplier
            const supplier = partners.find(p => p.id === suppId);
            const recipient = supplier?.email1 || supplier?.email || '';
            const subject = `RFQ: ${newDoc.document_no} | ${newDoc.subject || ''}`;
            
            const effectiveSalesperson = (formData.salesperson_name === 'N.R.KUMAR' || formData.salesperson_name === 'KUMAR' || !formData.salesperson_name) ? 'ANITHA' : (formData.salesperson_name || 'CEL-RON Team');
            const effectiveEmail = (formData.salesperson_email === 'sales@celron.net' || formData.salesperson_email === 'kumar@celron.net' || !formData.salesperson_email) ? 'accounts@celron.net' : (formData.salesperson_email || 'sales@celron.net');
            const effectivePhone = (formData.salesperson_phone === '+65 97686891' || formData.salesperson_phone === '+65 81962270' || !formData.salesperson_phone) ? '+65 91090347' : (formData.salesperson_phone || '+65 81962270');

            const defaultAddress = '10, Jln, Besar, "Sim Lim Tower", #03-05, Singapore 208787';
            let footer = `\n\nBest Regards,\n\n${effectiveSalesperson}\n${settings?.company_name || 'CELRON ENTERPRISES PTE LTD'}\n${settings?.address || defaultAddress}\nEmail: ${effectiveEmail} | Tel: ${effectivePhone}`;
            if (effectiveSalesperson.toUpperCase().includes('ANITHA')) {
                footer = `\n\nBest Regards,\n\nANITHA HP:+65 81962270\nCELRON ENTERPRISES PTE LTD\n10, Jln, Besar, " Sim Lim Tower" #03-05, Singapore 208787\nEmail: accounts@celron.net | Tel: +6591090347\nweb: www.celron.net / www.celron.shop`;
            }
            const body = `Dear ${supplier?.name || 'Supplier'},\n\nPlease find attached our Request for Quotation (${newDoc.document_no}) for your review.\n\nPlease provide your best pricing and lead time.\n\n${footer}`;

            // We need to set the current document context for the PDF generator in sendEmail
            // Since we are not navigating, we just pass the info to the email preview
            setCustomVisibleContacts([]);
            setCustomOfficeContacts([]);
            setCompanySearch('');
            setOfficeSearch('');
            setShowCompanyDropdown(false);
            setShowOfficeDropdown(false);

            setEmailPreview({ 
                to: recipient, 
                cc: 'accounts@celron.net; acct.celron.sg@gmail.com', 
                bcc: 'celron.simlim0305@gmail.com', 
                subject, 
                body, 
                attachments: [],
                isFloat: true,
                floatDocId: newDoc.id,
                floatDocNo: newDoc.document_no
            });
            fetchDriveAttachments();

            setFloatingProcess({
                isActive: true,
                suppliers: list,
                currentIndex: index
            });
            
            setShowFloatModal(false);
        } catch (err) {
            console.error('Float error:', err);
            alert('Failed to process float for supplier: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const performWhatsAppShare = async (customMessage, phone = null) => {
        setSaving(true);
        try {
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
            
            let popup = null;
            // On desktop, we MUST open the popup immediately before any async await to avoid popup blockers
            if (!isMobile && phone) {
                const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(customMessage || '')}`;
                popup = window.open(waUrl, '_blank');
            }

            // High Fidelity PDF Generation from the unified layout
            console.log('Generating high-fidelity PDF from layout...');
            const element = printRef.current;
            const opt = {
                margin: [8, 0, 12, 0],
                filename: `${getDocumentDisplayName()}.pdf`,
                image: { type: 'jpeg', quality: 0.95 },
                html2canvas: { 
                    scale: 2, 
                    useCORS: true, 
                    allowTaint: false, 
                    scrollX: 0, 
                    scrollY: 0, 
                    logging: false,
                    backgroundColor: '#ffffff'
                },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
                pagebreak: { 
                    mode: ['avoid-all', 'css', 'legacy'],
                    avoid: ['tr', '.print-row', '.page-break-avoid', 'thead']
                }
            };

            if (isMobile && navigator.share && navigator.canShare && !phone) {
                // Use native share on mobile when no specific phone is targeted
                const pdfBlob = await html2pdf().set(opt).from(element).outputPdf('blob');
                const file = new File([pdfBlob], opt.filename, { type: 'application/pdf' });
                if (navigator.canShare({ files: [file] })) {
                    await navigator.share({ files: [file], title: opt.filename, text: customMessage || '' });
                } else {
                    await html2pdf().set(opt).from(element).save();
                    alert("PDF downloaded! Please attach it manually to your WhatsApp chat.");
                }
            } else {
                // On Desktop, or when targeting a specific phone: Download PDF directly using html2pdf's built-in save
                await html2pdf().set(opt).from(element).save();

                if (!phone) {
                    alert("PDF downloaded! Please attach it manually to your WhatsApp chat.");
                }
            }
        } catch (err) {
            console.error('[WhatsApp Share] Direct file share failed:', err);
            alert(`Failed to share or download PDF. Error: ${err.message || err}`);
        } finally {
            setSaving(false);
        }
    };

    const sendEmail = async () => {
        // --- Validation before sending ---
        const recipientTo = (emailPreview?.to || '').trim();
        if (!recipientTo) {
            toast.error('Please enter a recipient email address in the "To" field before sending.');
            return;
        }

        setSaving(true);
        const apiUrl = `${import.meta.env.VITE_API_URL || ''}/api/send-email`;
        console.log('[Email] Sending to API:', apiUrl, '| Recipient:', recipientTo);
        try {
            // Determine if we are in a floating process
            const isFloat = emailPreview?.isFloat;
            const targetDocId = isFloat ? emailPreview.floatDocId : id;
            const targetDocNo = isFloat ? emailPreview.floatDocNo : formData.document_no;
            const targetDocType = isFloat ? 'Enquiry' : formData.document_type;

            if (!isFloat) {
                const newStatus = formData.status === 'Draft' ? 'Sent' : formData.status;
                const updatedData = { ...formData, status: newStatus };
                setFormData(updatedData);

                if (!isNew) {
                    const dataToSave = { ...updatedData, company_id: profile.company_id };
                    await saveWorkflowDocument(dataToSave, lineItems);
                }
            } else {
                // Update status of the floated document to Sent
                await supabase.from('workflow_documents').update({ status: 'Sent' }).eq('id', targetDocId);
            }

            // High Fidelity PDF Generation (Only for float)
            let systemPdf = null;
            if (isFloat) {
                console.log('Generating PDF for floated RFQ...');
                const { data: floatDoc } = await getWorkflowDocumentById(targetDocId);
                const pdfBlob = await generateSleekPDF({
                    ...floatDoc,
                    partners: floatDoc.partners || partners.find(p => p.id === floatDoc.partner_id),
                    vessels: floatDoc.vessels || vessels.find(v => v.id === floatDoc.vessel_id),
                    work_locations: floatDoc.work_locations || workLocations.find(wl => wl.id === floatDoc.work_location_id),
                    contacts: floatDoc.contacts || contacts.find(c => c.id === floatDoc.contact_id)
                }, settings, 'blob');

                const reader = new FileReader();
                const b64Pdf = await new Promise((resolve) => {
                    reader.onloadend = () => resolve(reader.result.split(',')[1]);
                    reader.readAsDataURL(pdfBlob);
                });

                systemPdf = {
                    name: `${targetDocType}_${targetDocNo || 'Draft'}.pdf`,
                    content: `base64,${b64Pdf}`,
                    type: 'application/pdf'
                };
            }

            // Determine sender
            const isAccountDoc = ['Invoice', 'Receipt', 'Credit Note'].includes(targetDocType);
            const fallbackSalesEmail = settings?.sales_email || 'sales@celron.net';
            const fallbackAccountsEmail = settings?.accounts_email || 'accounts@celron.net';
            const fromEmail = isAccountDoc ? fallbackAccountsEmail : fallbackSalesEmail;

            // Helper to compress image if large
            const compressAttachmentImage = async (file) => {
                if (!file.type || !file.type.startsWith('image/') || file.size < 1024 * 800) return file;
                return new Promise((resolve) => {
                    const img = new Image();
                    const reader = new FileReader();
                    reader.onload = (e) => {
                        img.onload = () => {
                            const maxDim = 1600;
                            let width = img.width;
                            let height = img.height;
                            if (width > maxDim || height > maxDim) {
                                if (width > height) {
                                    height = Math.round((height * maxDim) / width);
                                    width = maxDim;
                                } else {
                                    width = Math.round((width * maxDim) / height);
                                    height = maxDim;
                                }
                            }
                            const canvas = document.createElement('canvas');
                            canvas.width = width;
                            canvas.height = height;
                            const ctx = canvas.getContext('2d');
                            ctx.drawImage(img, 0, 0, width, height);
                            canvas.toBlob((blob) => {
                                if (blob && blob.size < file.size) {
                                    resolve(new File([blob], file.name, { type: 'image/jpeg' }));
                                } else {
                                    resolve(file);
                                }
                            }, 'image/jpeg', 0.82);
                        };
                        img.src = e.target.result;
                    };
                    reader.readAsDataURL(file);
                });
            };

            const totalRawBytes = (emailPreview.attachments || []).reduce((acc, f) => acc + (f.size || 0), 0);
            const useServerSideFetch = totalRawBytes > 2.2 * 1024 * 1024;
            const gToken = getStoredToken();

            const customAttachments = await Promise.all((emailPreview.attachments || []).map(async (file) => {
                const processed = await compressAttachmentImage(file);

                // If payload is large (>2.2 MB total), avoid base64 in the HTTP request body for large files (>800 KB)
                if (useServerSideFetch && processed.size > 800 * 1024) {
                    // 1. If already on Google Drive, let backend fetch directly from Drive
                    if (file.driveFileId && gToken) {
                        return {
                            name: processed.name,
                            type: processed.type,
                            driveFileId: file.driveFileId,
                            googleAccessToken: gToken
                        };
                    }
                    // 2. If Google Drive token is available, upload temp copy to job folder / root and pass driveFileId
                    if (gToken) {
                        try {
                            const targetFolder = worksuiteFolderId || supportDocsFolderId || explorerFolderId || null;
                            const uploaded = await uploadFileToDrive(gToken, processed, targetFolder ? { folderId: targetFolder } : {});
                            if (uploaded?.id) {
                                return {
                                    name: processed.name,
                                    type: processed.type,
                                    driveFileId: uploaded.id,
                                    googleAccessToken: gToken
                                };
                            }
                        } catch (driveUpErr) {
                            console.warn('[Email] Drive staging fallback failed, trying Supabase storage:', driveUpErr);
                        }
                    }
                    // 3. Fallback: upload to Supabase Storage 'company_assets' and send public URL
                    try {
                        const { uploadFile } = await import('../../lib/store');
                        const publicUrl = await uploadFile('company_assets', 'email_temp', processed);
                        if (publicUrl) {
                            return {
                                name: processed.name,
                                type: processed.type,
                                url: publicUrl
                            };
                        }
                    } catch (sbUpErr) {
                        console.warn('[Email] Supabase storage staging failed, falling back to inline base64:', sbUpErr);
                    }
                }

                return new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onload = (e) => resolve({ name: processed.name, type: processed.type, content: e.target.result });
                    reader.readAsDataURL(processed);
                });
            }));

            const finalAttachments = systemPdf ? [systemPdf, ...customAttachments] : customAttachments;

            const effectiveCompanyId = profile?.company_id || activeCompanyId || formData.company_id || '8431cd0b-7449-44a5-8213-2a8680d09ebe';
            const payload = {
                company_id: effectiveCompanyId,
                from_email: fromEmail,
                to: emailPreview.to,
                cc: emailPreview.cc,
                bcc: emailPreview.bcc,
                subject: emailPreview.subject,
                body: emailPreview.body,
                attachments: finalAttachments
            };

            const payloadString = JSON.stringify(payload);
            if (payloadString.length > 4.4 * 1024 * 1024) {
                const totalMB = (payloadString.length / (1024 * 1024)).toFixed(1);
                toast.error(`Total inline attachment size (${totalMB} MB) exceeds the 4.4 MB limit. Please connect Google Drive so large attachments can be routed automatically.`);
                setSaving(false);
                return;
            }

            const { data: { session: authSession } } = await supabase.auth.getSession();
            const authHeaders = {
                'Content-Type': 'application/json',
                ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {})
            };

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 45000);

            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: authHeaders,
                signal: controller.signal,
                body: payloadString
            });

            clearTimeout(timeoutId);

            const contentType = response.headers.get("content-type");
            if (contentType && contentType.indexOf("application/json") !== -1) {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Server error');
                
                alert(`Email dispatched successfully!`);
                setEmailPreview(null);

                // Handle sequential floating
                if (isFloat && floatingProcess.isActive) {
                    const nextIndex = floatingProcess.currentIndex + 1;
                    if (nextIndex < floatingProcess.suppliers.length) {
                        handleNextFloat(nextIndex);
                    } else {
                        alert(`Finished floating enquiry to ${floatingProcess.suppliers.length} suppliers.`);
                        setFloatingProcess({ isActive: false, suppliers: [], currentIndex: 0 });
                        navigate('/workflows');
                    }
                }
            } else {
                const text = await response.text();
                throw new Error('Email server error: ' + text.substring(0, 100));
            }
        } catch (err) {
            console.error('Failed to send email:', err);
            if (err.message?.includes('fetch')) {
                toast.error(`Could not reach email server. Is the backend running on port 4001?`);
            } else {
                toast.error(`Email failed: ${err.message}`);
            }
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <div className="text-center py-20">Loading Document...</div>;

    const renderModalContent = () => {
        const initialData = modal.initialData;
        switch (modal.type) {
            case 'partner_id':
            case 'contact_id': {
                const defaultPartnerType = ['Enquiry', 'Purchase Order', 'RFQ'].includes(formData.document_type) ? 'Supplier' : 'Customer';
                const isAddingNewPartner = modal.type === 'partner_id' && modal.mode === 'add';
                const partner = isAddingNewPartner
                    ? (initialData || { types: [defaultPartnerType] })
                    : (partners.find(p => p.id === formData.partner_id) || (modal.type === 'partner_id' ? initialData : null));
                const contact = isAddingNewPartner
                    ? null
                    : (modal.mode === 'add' && modal.type === 'contact_id' ? null : (contacts.find(c => c.id === formData.contact_id) || (modal.type === 'contact_id' ? initialData : null)));
                
                return (
                    <QuickPartnerContactDualAdd 
                        company_id={profile.company_id} 
                        defaultType={defaultPartnerType}
                        initialPartner={partner || { types: [defaultPartnerType] }}
                        initialContact={contact}
                        partners={partners}
                        onSuccess={handleQuickAddSuccess} 
                        onCancel={() => setModal({ isOpen: false, type: null })} 
                    />
                );
            }
            case 'vessel_id':
                return <QuickVesselAdd company_id={profile.company_id} initialData={initialData} onSuccess={handleQuickAddSuccess} onCancel={() => setModal({ isOpen: false, type: null })} />;
            case 'work_location_id':
                return <QuickWorkLocationAdd company_id={profile.company_id} initialData={initialData} onSuccess={handleQuickAddSuccess} onCancel={() => setModal({ isOpen: false, type: null })} />;
            case 'job_major':
                return <QuickJobMajorAdd company_id={profile.company_id} onSuccess={handleQuickAddSuccess} onCancel={() => setModal({ isOpen: false, type: null })} onRefresh={fetchJobMajorCategoriesList} />;
            default:
                return null;
        }
    };

    const getModalTitle = () => {
        switch (modal.type) {
            case 'partner_id': return modal.mode === 'add' ? 'Add New Partner' : 'Customer & Contact Management';
            case 'contact_id': return 'Customer & Contact Management';
            case 'vessel_id': return 'Add New Vessel';
            case 'work_location_id': return 'Add New Location';
            case 'job_major': return 'Add New Job Category';
            default: return '';
        }
    };

    const getModalIcon = () => {
        switch (modal.type) {
            case 'partner_id': return User;
            case 'contact_id': return Users;
            case 'vessel_id': return Ship;
            case 'work_location_id': return MapPin;
            case 'job_major': return Plus;
            default: return Settings;
        }
    };

    const handleGoBack = () => {
        const returnTo = searchParams.get('return_to');
        if (returnTo) {
            navigate(returnTo);
            return;
        }
        if (window.history.state && window.history.state.idx > 0) {
            navigate(-1);
        } else {
            const docType = (formData?.document_type || type || '').toLowerCase();
            if (docType.includes('job')) {
                navigate('/workflows/jobs-dashboard');
            } else if (docType.includes('enquiry')) {
                navigate('/enquiries');
            } else if (docType.includes('quotation')) {
                navigate('/quotations');
            } else if (docType.includes('purchase')) {
                navigate('/purchase-orders');
            } else if (docType.includes('delivery')) {
                navigate('/delivery-orders');
            } else if (docType.includes('service')) {
                navigate('/service-reports');
            } else if (docType.includes('proforma')) {
                navigate('/proforma-invoices');
            } else if (docType.includes('packing')) {
                navigate('/packing-lists');
            } else if (docType.includes('invoice') || docType.includes('tax')) {
                navigate('/invoices');
            } else if (docType.includes('certificate')) {
                navigate('/workflows?type=Certificate');
            } else if (docType.includes('payment received')) {
                navigate('/workflows?type=Payment Received');
            } else if (docType.includes('order acknowledgment')) {
                navigate('/workflows?type=Order Acknowledgment');
            } else if (docType.includes('statement') || docType.includes('soa')) {
                navigate('/soa');
            } else {
                navigate('/workflows');
            }
        }
    };

    return (
        <div className="workflow-editor-theme" style={{ overflow: 'visible' }}>
            {/* Header / Actions */}
            <header className="editor-header">
                {/* Tier 1: Document Identity & Core Actions */}
                <div className="editor-header-top-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '16px', flexWrap: 'wrap' }}>
                    {/* Left: Document info */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <button className="icon-btn" onClick={handleGoBack} title="Go Back">
                            <ArrowLeft size={18} />
                        </button>
                        <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ 
                                    fontSize: '0.68rem', 
                                    fontWeight: 700, 
                                    color: '#475569', 
                                    textTransform: 'uppercase', 
                                    letterSpacing: '0.06em', 
                                    background: '#f1f5f9', 
                                    padding: '2px 8px', 
                                    borderRadius: '6px' 
                                }}>
                                    {formData.document_type || 'DOCUMENT'}
                                </span>
                                {formData.status && (
                                    <span style={{ 
                                        fontSize: '0.68rem', 
                                        fontWeight: 700, 
                                        color: formData.status === 'Draft' ? '#64748b' : (formData.status === 'Sent' ? '#2563eb' : '#059669'), 
                                        background: formData.status === 'Draft' ? '#f8fafc' : (formData.status === 'Sent' ? '#eff6ff' : '#ecfdf5'), 
                                        padding: '2px 8px', 
                                        borderRadius: '6px' 
                                    }}>
                                        {formData.status}
                                    </span>
                                )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', marginTop: '2px' }}>
                                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                                    <input 
                                        type="text" 
                                        value={formData.document_no || ''} 
                                        onChange={(e) => {
                                            const nextVal = e.target.value.toUpperCase();
                                            setFormData(prev => {
                                                const updated = { ...prev, document_no: nextVal };
                                                if (prev.document_type === 'Job') {
                                                    updated.assigned_job_no = nextVal;
                                                }
                                                return updated;
                                            });
                                        }}
                                        className="doc-no-input"
                                        style={{
                                            fontSize: '1.25rem',
                                            fontWeight: 800,
                                            color: 'var(--text-primary)',
                                            background: 'transparent',
                                            border: 'none',
                                            padding: '0 4px',
                                            margin: 0,
                                            width: 'auto',
                                            minWidth: '150px',
                                            outline: 'none',
                                            fontFamily: 'inherit',
                                            cursor: 'text'
                                        }}
                                        placeholder="Draft"
                                        title="Click to edit document number"
                                    />
                                    <Pencil size={12} style={{ color: '#94a3b8', pointerEvents: 'none', opacity: 0.5 }} />
                                    {formData.document_no && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleCopyText(formData.document_no, 'current-doc-header', `${formData.document_type || 'Doc'} No`);
                                            }}
                                            title={`Copy ${formData.document_no} to clipboard`}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '3px',
                                                marginLeft: '6px',
                                                padding: '2px 7px',
                                                borderRadius: '5px',
                                                border: copiedDocId === 'current-doc-header' ? '1px solid #86efac' : '1px solid #e2e8f0',
                                                background: copiedDocId === 'current-doc-header' ? '#dcfce7' : '#f8fafc',
                                                color: copiedDocId === 'current-doc-header' ? '#15803d' : '#64748b',
                                                fontSize: '0.72rem',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                transition: 'all 0.15s ease'
                                            }}
                                        >
                                            {copiedDocId === 'current-doc-header' ? <CheckCircle2 size={12} color="#15803d" /> : <Copy size={12} />}
                                            <span>{copiedDocId === 'current-doc-header' ? 'Copied' : 'Copy'}</span>
                                        </button>
                                    )}
                                </div>
                                {(formData.is_job || formData.assigned_job_no) && (
                                    <button
                                        type="button"
                                        onClick={handleGoToJob}
                                        title={`Click to open linked Job ${formData.assigned_job_no || ''}`}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            marginLeft: '10px',
                                            padding: '3px 10px',
                                            borderRadius: '16px',
                                            background: '#ecfdf5',
                                            color: '#047857',
                                            border: '1.5px solid #a7f3d0',
                                            fontSize: '0.78rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            transition: 'all 0.15s ease',
                                            boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                                        }}
                                        onMouseOver={e => {
                                            e.currentTarget.style.background = '#d1fae5';
                                            e.currentTarget.style.transform = 'translateY(-1px)';
                                        }}
                                        onMouseOut={e => {
                                            e.currentTarget.style.background = '#ecfdf5';
                                            e.currentTarget.style.transform = 'none';
                                        }}
                                    >
                                        <Briefcase size={12} />
                                        <span>Job: {formData.assigned_job_no || 'Linked'} ↗</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right: Core Actions (+ Suite, Print, Save, Close) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {/* + Suite Dropdown (Visible for Jobs and any Job-linked documents) */}
                        {!isNew && (formData.is_job || formData.assigned_job_no || formData.document_type === 'Job' || (suiteDocs && suiteDocs.length > 0)) && (
                            <div className={`dropdown ${openDropdownMenu === 'suite' ? 'open' : ''}`} style={{ position: 'relative' }}>
                                <button 
                                    type="button"
                                    className="btn-vibrant" 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenDropdownMenu(prev => prev === 'suite' ? null : 'suite');
                                    }}
                                    style={{ 
                                        background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)', 
                                        color: '#fff', 
                                        border: 'none', 
                                        padding: '8px 14px', 
                                        fontSize: '0.85rem',
                                        fontWeight: 700,
                                        borderRadius: '8px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        boxShadow: '0 2px 6px rgba(124, 58, 237, 0.25)',
                                        cursor: 'pointer'
                                    }}
                                    title="Generate Associated Job Suite Documents"
                                >
                                    <Plus size={16} /> <span>+ Suite</span> <ChevronDown size={14} style={{ transform: openDropdownMenu === 'suite' ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                                </button>
                                <div className="dropdown-content" style={{ right: 0, minWidth: '240px', maxHeight: '420px', zIndex: 120 }} onClick={() => setOpenDropdownMenu(null)}>
                                    <div style={{ padding: '6px 12px', fontSize: '0.72rem', fontWeight: 700, color: '#6b21a8', background: '#f5f3ff', borderBottom: '1px solid #ede9fe', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                        Add to Job Suite
                                    </div>
                                    <button onClick={() => handleGenerateAssociatedDoc('Order Acknowledgment')}>Order Acknowledgment (ORA)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Delivery Order')}>Delivery Order (DO)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Packing List')}>Packing List (PKL)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Proforma Invoice')}>Proforma Invoice (PRO)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Tax Invoice')}>Tax Invoice (INV)</button>
                                    <button 
                                        type="button"
                                        onClick={handlePrintInvAndDo} 
                                        style={{ background: '#eef2ff', color: '#4f46e5', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', borderTop: '1px solid #e0e7ff', borderBottom: '1px solid #e0e7ff', margin: '2px 0', padding: '10px 14px' }}
                                        title="Continuous Print of Tax Invoice (INV) + Delivery Order (DO) in one PDF"
                                    >
                                        <Printer size={15} color="#4f46e5" /> Tax Invoice + Delivery Order (INV+DO)
                                    </button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Credit Note')} style={{ color: '#e11d48', fontWeight: 600 }}>Credit Note (CRN)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Certificate')}>Certificate (CERT)</button>
                                    <button onClick={() => handleGenerateAssociatedDoc('Service Report')}>Service Report (SR)</button>
                                </div>
                            </div>
                        )}

                        {/* Print Dropdown */}
                        {(formData.is_job || formData.assigned_job_no) ? (
                            <div className={`dropdown ${openDropdownMenu === 'print' ? 'open' : ''}`} style={{ position: 'relative' }}>
                                <button 
                                    type="button"
                                    className="btn-vibrant-secondary" 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenDropdownMenu(prev => prev === 'print' ? null : 'print');
                                    }}
                                    style={{ 
                                        border: '1px solid #cbd5e1', 
                                        background: '#ffffff', 
                                        padding: '8px 14px', 
                                        fontSize: '0.85rem', 
                                        fontWeight: 600,
                                        display: 'flex', 
                                        alignItems: 'center', 
                                        gap: '6px',
                                        borderRadius: '8px',
                                        color: '#334155',
                                        cursor: 'pointer'
                                    }} 
                                    title="Print PDF Options"
                                >
                                    <Printer size={16} /> <span>Print</span> <ChevronDown size={13} style={{ transform: openDropdownMenu === 'print' ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                                </button>
                                <div className="dropdown-content" style={{ right: 0, minWidth: '220px', zIndex: 120 }} onClick={() => setOpenDropdownMenu(null)}>
                                    <button type="button" onClick={handlePrint} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Printer size={14} /> Print {formData.document_type || 'Document'}
                                    </button>
                                    <button 
                                        type="button" 
                                        onClick={handlePrintInvAndDo} 
                                        style={{ color: '#4f46e5', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', borderTop: '1px solid #f1f5f9' }}
                                        title="Print Tax Invoice + Delivery Order in one continuous PDF"
                                    >
                                        <Printer size={14} /> Print INV + DO (Continuous)
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button 
                                className="btn-vibrant-secondary" 
                                onClick={handlePrint} 
                                style={{ 
                                    border: '1px solid #cbd5e1', 
                                    background: '#ffffff', 
                                    padding: '8px 14px', 
                                    fontSize: '0.85rem', 
                                    fontWeight: 600,
                                    borderRadius: '8px',
                                    color: '#334155'
                                }} 
                                title="Print PDF"
                            >
                                <Printer size={16} /> <span>Print</span>
                            </button>
                        )}

                        {/* Saved Status Indicator */}
                        {lastSavedTime && (
                            <div 
                                style={{ 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '5px', 
                                    background: '#ecfdf5', 
                                    border: '1.5px solid #a7f3d0', 
                                    color: '#065f46', 
                                    padding: '6px 12px', 
                                    borderRadius: '8px', 
                                    fontSize: '0.78rem', 
                                    fontWeight: 700,
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                                }} 
                                title={`Saved to database: ${new Date(lastSavedTime).toLocaleString()}`}
                            >
                                <CheckCircle2 size={13} color="#059669" />
                                <span>Saved: {new Date(lastSavedTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
                            </div>
                        )}

                        {/* Save button */}
                        <button 
                            className="btn-vibrant" 
                            onClick={handleSave} 
                            disabled={saving} 
                            style={{ 
                                background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)', 
                                color: '#fff',
                                padding: '8px 18px', 
                                fontSize: '0.85rem',
                                fontWeight: 700,
                                borderRadius: '8px',
                                border: 'none',
                                boxShadow: '0 2px 6px rgba(37, 99, 235, 0.25)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <Save size={16} /> {saving ? 'Saving...' : 'Save'}
                        </button>

                        {/* Close Editor button */}
                        <button 
                            className="icon-btn" 
                            onClick={handleGoBack} 
                            style={{ 
                                background: '#fee2e2', 
                                color: '#ef4444', 
                                border: '1px solid #fecaca', 
                                padding: '8px',
                                borderRadius: '8px' 
                            }} 
                            title="Close Editor"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Tier 2: Document Utility & Workflow Toolbar Strip */}
                <div className="editor-header-bottom-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '12px', flexWrap: 'wrap', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                    {/* Left Toolbar Group: Tools & Annotations */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {/* Paired Document Simultaneous Sync & Switch Bar */}
                        {pairedCounterpart && (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#eff6ff', border: '1.5px solid #bfdbfe', padding: '3px 8px', borderRadius: '8px' }}>
                                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#1e40af', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <ArrowRightLeft size={12} color="#2563eb" />
                                    <span>Paired: {pairedCounterpart.document_type} ({pairedCounterpart.document_no})</span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => handleSyncToCounterpart(pairedCounterpart, false)}
                                    style={{ 
                                        background: '#2563eb', 
                                        color: '#fff', 
                                        border: 'none', 
                                        borderRadius: '5px', 
                                        padding: '3px 8px', 
                                        fontSize: '0.72rem', 
                                        fontWeight: 700, 
                                        cursor: 'pointer', 
                                        display: 'inline-flex', 
                                        alignItems: 'center', 
                                        gap: '3px',
                                        boxShadow: '0 1px 2px rgba(37,99,235,0.2)'
                                    }}
                                    title="Push current line items, quantities, and vessel details to paired document"
                                >
                                    <Sparkles size={11} /> ⚡ Sync to {pairedCounterpart.document_type === 'Tax Invoice' ? 'INV' : 'DO'}
                                </button>
                                <label 
                                    style={{ fontSize: '0.72rem', color: '#1e3a8a', display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', margin: 0, fontWeight: 600 }}
                                    title="When checked, saving this document automatically updates the paired document with the latest items"
                                >
                                    <input 
                                        type="checkbox" 
                                        checked={autoSyncToCounterpart} 
                                        onChange={e => setAutoSyncToCounterpart(e.target.checked)} 
                                        style={{ cursor: 'pointer', margin: 0 }}
                                    />
                                    Auto-Sync on Save
                                </label>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        await handleSave();
                                        navigate(`/workflows/editor/${encodeURIComponent(pairedCounterpart.document_type)}/${pairedCounterpart.id}`);
                                    }}
                                    style={{ 
                                        background: '#ffffff', 
                                        color: '#2563eb', 
                                        border: '1px solid #93c5fd', 
                                        borderRadius: '5px', 
                                        padding: '3px 8px', 
                                        fontSize: '0.72rem', 
                                        fontWeight: 700, 
                                        cursor: 'pointer' 
                                    }}
                                    title={`Save current document and switch to editing ${pairedCounterpart.document_no}`}
                                >
                                    Switch to {pairedCounterpart.document_no?.split('-')[0] || 'Doc'} ↗
                                </button>
                            </div>
                        )}
                        {/* Signature Visible/Hidden */}
                        <button 
                            className={`btn-vibrant-secondary ${!showSignature ? 'off' : ''}`} 
                            onClick={() => setShowSignature(!showSignature)}
                            style={{ 
                                background: showSignature ? '#f8fafc' : '#ffffff', 
                                border: '1px solid #e2e8f0',
                                padding: '6px 10px',
                                fontSize: '0.8rem',
                                fontWeight: 500,
                                borderRadius: '7px',
                                color: showSignature ? '#0f172a' : '#94a3b8',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px'
                            }}
                            title={showSignature ? "Signature Visible in PDF" : "Signature Hidden in PDF"}
                        >
                            {showSignature ? <Eye size={15} color="#2563eb" /> : <EyeOff size={15} color="#94a3b8" />}
                            <span style={{ fontSize: '0.78rem' }}>{showSignature ? 'Sign On' : 'Sign Off'}</span>
                        </button>

                        {/* Zero Total for Quotation */}
                        {formData.document_type === 'Quotation' && (
                            <button 
                                type="button"
                                className={`btn-vibrant-secondary ${isZeroTotal ? 'active' : ''}`}
                                onClick={() => handleToggleZeroTotal(!isZeroTotal)}
                                style={{ 
                                    background: isZeroTotal ? '#eff6ff' : '#ffffff', 
                                    border: isZeroTotal ? '1.5px solid #3b82f6' : '1px solid #e2e8f0',
                                    color: isZeroTotal ? '#1d4ed8' : '#64748b',
                                    padding: '6px 10px',
                                    fontSize: '0.8rem',
                                    fontWeight: isZeroTotal ? 700 : 500,
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px'
                                }}
                                title={isZeroTotal ? "Total is set to 0.00 (Customer to Pick Services)" : "Click to show Total as 0.00 in Print/Email (Customer Options)"}
                            >
                                <CheckCircle2 size={15} color={isZeroTotal ? "#2563eb" : "#94a3b8"} />
                                <span>{isZeroTotal ? 'Total: 0.00' : 'Zero Total'}</span>
                            </button>
                        )}

                        {/* Sign & Annotate */}
                        <button 
                            className="btn-vibrant-secondary" 
                            onClick={handleAnnotate} 
                            disabled={saving} 
                            style={{ 
                                border: '1px solid #e2e8f0', 
                                background: '#ffffff', 
                                padding: '6px 11px', 
                                fontSize: '0.8rem', 
                                fontWeight: 500,
                                borderRadius: '7px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                color: '#334155'
                            }} 
                            title="Sign & Annotate Document"
                        >
                            <Pencil size={15} color="#6366f1" /> <span>Sign</span>
                        </button>

                        {/* Calendar Reminder */}
                        <button 
                            className="btn-vibrant-secondary" 
                            onClick={() => setCalendarModal({
                                isOpen: true,
                                title: `[${formData.document_no || formData.assigned_job_no || 'Doc'}] ${formData.document_type} - ${formData.partner_id ? (partners.find(p => p.id === formData.partner_id)?.name || '') : ''}`,
                                date: formData.expiry_date || formData.issue_date || new Date().toISOString().split('T')[0],
                                location: formData.vessel_name ? `Vessel: ${formData.vessel_name}` : (formData.location_name || ''),
                                activityType: `${formData.document_type} Milestone`,
                                jobNo: formData.assigned_job_no || formData.document_no
                            })}
                            style={{ 
                                border: '1px solid #e2e8f0', 
                                background: '#ffffff', 
                                padding: '6px 11px', 
                                fontSize: '0.8rem', 
                                fontWeight: 500,
                                borderRadius: '7px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                color: '#0284c7' 
                            }} 
                            title="Schedule Google Calendar Reminder"
                        >
                            <Calendar size={15} /> <span>Remind</span>
                        </button>

                        {/* DO Shipping Label Sticker */}
                        {(formData.document_type === 'Delivery Order' || formData.document_type === 'Packing List' || formData.document_type === 'Tax Invoice' || formData.is_job || formData.assigned_job_no) && !isNew && (
                            <button 
                                className="btn-vibrant-secondary" 
                                onClick={() => {
                                    const targetDoc = formData.document_type === 'Delivery Order' 
                                        ? { ...formData, items: lineItems, partners: partners.find(p => p.id === formData.partner_id), contacts: contacts.find(c => c.id === formData.contact_id), vessels: vessels.find(v => v.id === formData.vessel_id), work_locations: workLocations.find(w => w.id === formData.work_location_id) } 
                                        : ((suiteDocs || []).find(d => d.document_type === 'Delivery Order') || { ...formData, items: lineItems, partners: partners.find(p => p.id === formData.partner_id), contacts: contacts.find(c => c.id === formData.contact_id), vessels: vessels.find(v => v.id === formData.vessel_id), work_locations: workLocations.find(w => w.id === formData.work_location_id) });
                                    setDoLabelModal({ isOpen: true, doc: targetDoc });
                                }}
                                style={{ 
                                    background: '#ecfdf5', 
                                    color: '#047857', 
                                    border: '1px solid #a7f3d0', 
                                    padding: '6px 11px', 
                                    fontSize: '0.8rem', 
                                    fontWeight: 600,
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px'
                                }} 
                                title="Print DO Shipping Sticker / Label (4x6, A6, Half-A4, A4)"
                            >
                                <Truck size={15} /> <span>DO Label</span>
                            </button>
                        )}
                    </div>

                    {/* Right Toolbar Group: Communication, Financial, Lifecycle */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {/* Email */}
                        <button 
                            className="btn-vibrant-secondary" 
                            onClick={handleEmail} 
                            style={{ 
                                border: '1px solid #e2e8f0', 
                                background: '#ffffff', 
                                padding: '6px 11px', 
                                fontSize: '0.8rem', 
                                fontWeight: 500,
                                borderRadius: '7px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                color: '#334155'
                            }}
                            title="Compose & Send Email"
                        >
                            <Send size={15} color="#2563eb" /> <span>Email</span>
                        </button>

                        {/* WhatsApp */}
                        <button 
                            className="btn-vibrant-secondary" 
                            style={{ 
                                background: '#25D366', 
                                color: '#fff', 
                                border: 'none', 
                                padding: '6px 12px', 
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                borderRadius: '7px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px'
                            }} 
                            onClick={handleWhatsApp}
                            title="Share via WhatsApp"
                        >
                            <MessageSquare size={15} /> <span>WhatsApp</span>
                        </button>

                        {/* Payment Button (for Invoices) */}
                        {(formData.document_type === 'Tax Invoice' || formData.document_type === 'Proforma Invoice') && !isNew && (
                            <button 
                                className="btn-vibrant" 
                                style={{ 
                                    background: '#ef4444', 
                                    color: '#fff', 
                                    border: 'none', 
                                    padding: '6px 12px', 
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px'
                                }} 
                                onClick={() => {
                                    setPaymentPrefill(formData);
                                    setShowPaymentModal(true);
                                }}
                                title="Record Payment for this Invoice"
                            >
                                <CreditCard size={15} /> <span>Payment</span>
                            </button>
                        )}

                        {/* Revision */}
                        {!isNew && (
                            <button 
                                className="btn-vibrant-secondary" 
                                onClick={handleRevision} 
                                style={{ 
                                    border: '1px solid #e2e8f0', 
                                    background: '#ffffff', 
                                    padding: '6px 11px', 
                                    fontSize: '0.8rem', 
                                    fontWeight: 500,
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    color: '#334155'
                                }}
                                title="Create New Revision (e.g. Rev A)"
                            >
                                <FileText size={15} color="#64748b" /> <span>Revision</span>
                            </button>
                        )}

                        {/* Duplicate / Copy Current Document */}
                        {!isNew && (
                            <button 
                                type="button"
                                className="btn-vibrant-secondary" 
                                onClick={handleDuplicateCurrentDoc} 
                                disabled={saving}
                                style={{ 
                                    border: '1px solid #c7d2fe', 
                                    background: '#eef2ff', 
                                    color: '#4338ca',
                                    padding: '6px 11px', 
                                    fontSize: '0.8rem', 
                                    fontWeight: 600,
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    cursor: saving ? 'not-allowed' : 'pointer',
                                    transition: 'all 0.15s ease'
                                }}
                                title="Duplicate this Document (Creates a fresh copy with all items and details)"
                            >
                                <Copy size={14} color="#4338ca" /> <span>Duplicate</span>
                            </button>
                        )}

                        {/* Issue Credit Note (if Tax Invoice) */}
                        {!isNew && formData.document_type === 'Tax Invoice' && (
                            <button 
                                className="btn-vibrant" 
                                onClick={() => {
                                    const jobNo = formData.assigned_job_no || '';
                                    navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jobNo)}&source_id=${id}`);
                                }} 
                                disabled={saving} 
                                style={{ 
                                    background: 'linear-gradient(135deg, #e11d48, #be123c)', 
                                    color: '#fff', 
                                    padding: '6px 11px', 
                                    fontSize: '0.8rem', 
                                    fontWeight: 600, 
                                    borderRadius: '7px', 
                                    border: 'none', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '5px' 
                                }}
                                title="Issue a Credit Note against this Tax Invoice"
                            >
                                <RotateCcw size={15} /> <span>Issue Credit Note</span>
                            </button>
                        )}

                        {/* Reverse Dropdown */}
                        {!isNew && canAdmin && (
                            formData.document_type === 'Quotation' ||
                            ((formData.document_type === 'Tax Invoice' || formData.document_type === 'Proforma Invoice') && !formData.is_job) ||
                            (formData.is_job || formData.document_type === 'Job') ||
                            formData.document_type === 'Payment Received'
                        ) && (
                            <div className={`dropdown ${openDropdownMenu === 'reverse' ? 'open' : ''}`} style={{ position: 'relative' }}>
                                <button 
                                    type="button"
                                    className="btn-vibrant-secondary" 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenDropdownMenu(prev => prev === 'reverse' ? null : 'reverse');
                                    }}
                                    style={{ 
                                        background: '#64748b', 
                                        color: '#fff', 
                                        border: 'none', 
                                        padding: '6px 11px', 
                                        fontSize: '0.8rem',
                                        fontWeight: 500,
                                        borderRadius: '7px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        cursor: 'pointer'
                                    }}
                                    title="Reverse or Revert Document Status"
                                >
                                    <RefreshCw size={14} /> <span>Reverse</span> <ChevronDown size={13} style={{ transform: openDropdownMenu === 'reverse' ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                                </button>
                                <div className="dropdown-content" style={{ right: 0, minWidth: '220px', zIndex: 120 }} onClick={() => setOpenDropdownMenu(null)}>
                                    {formData.document_type === 'Quotation' && (
                                        <button onClick={handleRevertQuotationToEnquiry}>Revert Quotation to Enquiry</button>
                                    )}
                                    {(formData.document_type === 'Tax Invoice' || formData.document_type === 'Proforma Invoice') && !formData.is_job && (
                                        <button onClick={handleConvertInvoiceToJob}>Convert to Job Suite</button>
                                    )}
                                    {(formData.is_job || formData.document_type === 'Job') && (
                                        <>
                                            <button onClick={handleRevertJobToQuotation}>Revert Job to Quotation</button>
                                            {!formData.is_job && (
                                                <button onClick={handleConvertJobToJobSuite}>Convert to Job Suite</button>
                                            )}
                                        </>
                                    )}
                                    {formData.document_type === 'Payment Received' && (
                                        <button onClick={handleReversePayment}>Reverse / Void Payment</button>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Go to Job / To Job for Quotation/Enquiry */}
                        {!isNew && (formData.document_type?.toUpperCase() === 'QUOTATION' || formData.document_type?.toUpperCase() === 'ENQUIRY') && (
                            formData.is_job || formData.assigned_job_no ? (
                                <div className="dropdown" style={{ position: 'relative' }}>
                                    <button 
                                        type="button"
                                        className="btn-vibrant" 
                                        onClick={handleGoToJob}
                                        title={`Go to Job ${formData.assigned_job_no || ''}`}
                                        style={{ 
                                            background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)', 
                                            color: '#fff',
                                            border: 'none',
                                            padding: '6px 11px',
                                            fontSize: '0.8rem',
                                            cursor: 'pointer',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            borderRadius: '7px',
                                            fontWeight: 700
                                        }}
                                    >
                                        <Briefcase size={14} /> 
                                        <span>Go to Job {formData.assigned_job_no ? `(${formData.assigned_job_no})` : ''} ↗</span>
                                        <ChevronDown size={13} />
                                    </button>
                                    <div className="dropdown-content" style={{ right: 0, minWidth: '220px', zIndex: 120 }}>
                                        <button onClick={handleGoToJob} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <Briefcase size={14} color="#10b981" /> Open Job Details ({formData.assigned_job_no})
                                        </button>
                                        <button onClick={() => navigate(`/workflows/jobs-dashboard?search=${encodeURIComponent(formData.assigned_job_no || '')}`)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <LayoutDashboard size={14} color="#3b82f6" /> View in Job Control
                                        </button>
                                        <button onClick={() => navigate(`/workflows?type=Job&search=${encodeURIComponent(formData.assigned_job_no || '')}`)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <List size={14} color="#6366f1" /> View in Job Master Board
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <button 
                                    className="btn-vibrant" 
                                    onClick={handleConvertToJob} 
                                    disabled={saving} 
                                    style={{ 
                                        background: '#10b981', 
                                        padding: '6px 11px', 
                                        fontSize: '0.8rem', 
                                        cursor: 'pointer',
                                        borderRadius: '7px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px'
                                    }}
                                >
                                    <Package size={14} /> 
                                    <span>To Job</span>
                                </button>
                            )
                        )}

                        {/* To Invoice for Proforma Invoice */}
                        {!isNew && formData.document_type === 'Proforma Invoice' && (
                            <button 
                                className="btn-vibrant" 
                                onClick={handleConvertToTaxInvoice} 
                                disabled={saving} 
                                style={{ 
                                    background: '#ef4444', 
                                    padding: '6px 11px', 
                                    fontSize: '0.8rem',
                                    borderRadius: '7px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px'
                                }}
                            >
                                <FileText size={14} /> <span>To Invoice</span>
                            </button>
                        )}
                    </div>
                </div>
            </header>

            {/* Google Drive Integration card */}
            <div style={{ margin: '20px 40px 0 40px' }}>
                <div className="glass-panel animate-fade-in" style={{ padding: '16px 20px', borderRadius: '16px', border: '1px solid var(--border-color)', background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.04) 0%, rgba(16, 185, 129, 0.04) 100%)', backdropFilter: 'blur(8px)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div style={{ background: '#fef3c7', padding: '12px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <FolderOpen size={28} color="#f59e0b" fill="#f59e0b" fillOpacity={0.1} />
                            </div>
                            <div>
                                <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>Google Drive Workspace Folder</h3>
                                <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: '2px', margin: 0 }}>Access the centralized repository containing all job files and related documentation.</p>
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {formData.assigned_job_no && (
                                <button 
                                    type="button"
                                    onClick={handleGoToJob}
                                    className="btn btn-primary" 
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, padding: '10px 16px', borderRadius: '8px', background: '#10b981', borderColor: '#10b981', color: '#fff' }}
                                    title={`Open Job ${formData.assigned_job_no}`}
                                >
                                    <Briefcase size={16} /> Open Job: {formData.assigned_job_no} ↗
                                </button>
                            )}
                            {formData.assigned_job_no && (
                                <button 
                                    type="button"
                                    onClick={() => navigate(`/workflows/jobs-dashboard?search=${encodeURIComponent(formData.assigned_job_no)}`)}
                                    className="btn btn-secondary" 
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, padding: '10px 16px', borderRadius: '8px', borderColor: '#10b981', color: '#047857', background: '#ecfdf5' }}
                                    title="Open in Job Control Dashboard"
                                >
                                    <LayoutDashboard size={16} /> Job Control ↗
                                </button>
                            )}
                            <button 
                                onClick={() => navigate('/workflows?type=Job')}
                                className="btn btn-secondary" 
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, padding: '10px 16px', borderRadius: '8px' }}
                            >
                                <List size={16} /> View Job List Table
                            </button>
                            <button 
                                onClick={handleOpenJobDrive} 
                                className="btn btn-secondary" 
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', borderColor: '#3b82f6', color: '#1d4ed8', background: '#eff6ff', fontWeight: 700, padding: '10px 16px', transition: 'all 0.2s', borderRadius: '8px' }}
                            >
                                <Folder size={16} fill="#3b82f6" fillOpacity={0.15} /> Open Job Folder
                            </button>
                            <button 
                                onClick={handleManualUploadPDFToDrive} 
                                className="btn btn-secondary" 
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', borderColor: '#10b981', color: '#047857', background: '#ecfdf5', fontWeight: 700, padding: '10px 16px', transition: 'all 0.2s', borderRadius: '8px' }}
                                disabled={saving}
                            >
                                <UploadCloud size={16} /> Save PDF to Drive
                            </button>
                            <button 
                                onClick={handleOpenRootDrive} 
                                className="btn btn-secondary" 
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', borderColor: '#f59e0b', color: '#b45309', background: '#fffbeb', fontWeight: 700, padding: '10px 16px', transition: 'all 0.2s', borderRadius: '8px' }}
                            >
                                <ExternalLink size={16} /> Open Drive Root
                            </button>
                            {formData.partner_id && (
                                <button 
                                    onClick={handleOpenPartnerVault} 
                                    className="btn btn-secondary" 
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px', borderColor: '#818cf8', color: '#4338ca', background: '#eef2ff', fontWeight: 700, padding: '10px 16px', transition: 'all 0.2s', borderRadius: '8px' }}
                                    title={`Open ${formData.partners?.name || 'Partner'}'s Master Folder`}
                                >
                                    <Users size={16} /> Open Partner Vault
                                </button>
                            )}
                        </div>

                    </div>
                </div>
            </div>

            {/* Breadcrumb Status */}
            <div className="status-container" style={{ marginTop: '16px' }}>
                {['Draft', 'Sent', 'Confirmed', 'Cancelled'].map((s) => (
                    <div 
                        key={s}
                        className={`status-step ${formData.status === s ? (s === 'Confirmed' ? 'confirmed' : s === 'Cancelled' ? 'cancelled' : 'active') : ''}`}
                        onClick={async () => {
                            if (!canAdmin) return;
                            if (formData.status === s) return;
                            const confirmed = window.confirm(`Change status to ${s}?`);
                            if (confirmed) {
                                try {
                                    const updatePayload = { status: s };
                                    if (formData.document_type === 'Job' && s === 'Confirmed') {
                                        updatePayload.is_job = true;
                                        updatePayload.assigned_job_no = formData.document_no;
                                    }
                                    const { error } = await supabase.from('workflow_documents').update(updatePayload).eq('id', id);
                                    if (error) throw error;
                                    
                                    const updatedDoc = { 
                                        ...formData, 
                                        status: s,
                                        ...(formData.document_type === 'Job' && s === 'Confirmed' ? { is_job: true, assigned_job_no: formData.document_no } : {})
                                    };
                                    setFormData(updatedDoc);
                                    toast.success(`Status updated to ${s}`);

                                    if (formData.document_type === 'Job' && s === 'Confirmed') {
                                        autoUploadPDF(updatedDoc);
                                    }
                                } catch (err) {
                                    toast.error('Failed to update status');
                                }
                            }
                        }}
                        style={{ cursor: canAdmin ? 'pointer' : 'default', position: 'relative' }}
                        title={
                            s === 'Draft' ? 'Working copy, not yet finalized' :
                            s === 'Sent' ? 'Document shared with customer/supplier' :
                            s === 'Confirmed' ? 'Officially accepted/Job started' :
                            'Document voided'
                        }
                    >
                        {s}
                        {formData.status === s && <Info size={10} style={{ position: 'absolute', top: 2, right: 2 }} />}
                    </div>
                ))}
            </div>

            {/* Credit Note Linkage Banner */}
            {formData.document_type === 'Credit Note' && (
                <div style={{
                    margin: '0 24px 20px 24px',
                    padding: '14px 20px',
                    borderRadius: '14px',
                    background: '#fff1f2',
                    border: '1.5px solid #fecdd3',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                    boxShadow: '0 2px 10px rgba(225,29,72,0.06)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#e11d48', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                            <RotateCcw size={18} />
                        </div>
                        <div>
                            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#9f1239' }}>
                                Credit Note &bull; Reference Invoice #{formData.original_invoice_no || formData.customer_ref || 'Unlinked'}
                            </div>
                            <div style={{ fontSize: '0.8rem', color: '#be123c', marginTop: '2px' }}>
                                Assigned Job Number: <strong style={{ color: '#047857' }}>{formData.assigned_job_no || 'N/A'}</strong>
                                <span style={{ marginLeft: '12px', color: '#9f1239', fontWeight: 600 }}>
                                    &bull; Strictly linked to parent invoice &bull; Deducts from Statement of Account
                                </span>
                            </div>
                        </div>
                    </div>
                    {formData.original_document_id && (
                        <button
                            type="button"
                            onClick={() => navigate(`/workflows/editor/tax-invoice/${formData.original_document_id}`)}
                            style={{
                                padding: '6px 14px',
                                borderRadius: '8px',
                                border: '1px solid #fda4af',
                                background: '#ffffff',
                                color: '#e11d48',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}
                        >
                            <FileText size={14} /> View Original Invoice
                        </button>
                    )}
                </div>
            )}

            <div className="editor-content">
                {/* 1. Project Costing & Profit Summary */}
                <div id="section-costing" style={{ marginBottom: '24px' }}>
                    <div className="glass-panel project-costing" id="section-costing-summary">
                        <div style={{ marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <Calculator size={20} className="text-accent" />
                                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#1e293b' }}>Project Costing & Profit Summary</h3>
                            </div>
                        </div>

                        {/* Summary Cards */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', marginBottom: '16px' }}>
                            {(() => {
                                const isCN = resolveDocType(type)?.toUpperCase() === 'CREDIT NOTE' || formData.document_type === 'Credit Note';

                                // 1. Raw Supplier Expenses from bills
                                const rawExpenses = expenses.reduce((acc, curr) => acc + (parseFloat(curr.grand_total) || 0), 0);

                                // 2. Credit Note Amount
                                // If viewing a Credit Note, this document's total_amount IS the credit note:
                                // If viewing Invoice / Job, count all Credit Notes linked in workflowDocs:
                                let creditNoteAmount = 0;
                                if (isCN) {
                                    creditNoteAmount = parseFloat(formData.total_amount) || 0;
                                } else {
                                    const suiteCNs = (workflowDocs || []).filter(d => d.document_type === 'Credit Note');
                                    creditNoteAmount = suiteCNs.reduce((acc, curr) => acc + (parseFloat(curr.total_amount) || 0), 0);
                                }

                                // 3. Total Revenue (Invoice Amount)
                                let totalRevenue = 0;
                                let refInvoiceNo = null;
                                let refInvoiceId = null;

                                if (isCN) {
                                    const inv = linkedInvoiceDoc || (workflowDocs || []).find(d => 
                                        (d.document_type === 'Tax Invoice' || d.document_type === 'Proforma Invoice') &&
                                        (d.id === formData.original_document_id || d.document_no === formData.original_invoice_no || !formData.original_document_id)
                                    ) || (workflowDocs || []).find(d => d.document_type === 'Tax Invoice' || d.document_type === 'Proforma Invoice');

                                    if (inv) {
                                        totalRevenue = parseFloat(inv.total_amount) || 0;
                                        refInvoiceNo = inv.document_no;
                                        refInvoiceId = inv.id;
                                    } else {
                                        totalRevenue = parseFloat(formData.original_invoice_amount) || 0;
                                    }
                                    if (!refInvoiceNo && formData.original_invoice_no) {
                                        refInvoiceNo = formData.original_invoice_no;
                                    }
                                    if (!refInvoiceId && formData.original_document_id) {
                                        refInvoiceId = formData.original_document_id;
                                    }
                                } else {
                                    // If viewing Tax Invoice or Job, use formData.total_amount directly so live edits reflect immediately
                                    const invDoc = (workflowDocs || []).find(d => d.document_type === 'Tax Invoice');
                                    if (formData.document_type === 'Tax Invoice' || resolveDocType(type) === 'Tax Invoice' || formData.document_type === 'Job' || resolveDocType(type) === 'Job') {
                                        totalRevenue = parseFloat(formData.total_amount) || 0;
                                    } else if (invDoc) {
                                        totalRevenue = parseFloat(invDoc.total_amount) || 0;
                                    } else {
                                        totalRevenue = parseFloat(formData.total_amount) || 0;
                                    }
                                }

                                // 4. Total Expenses = Expenses + Credit Note Amount
                                const totalExpenses = rawExpenses + creditNoteAmount;

                                // 5. Gross Profit & Profit Margin
                                const profit = totalRevenue - totalExpenses;
                                const margin = totalRevenue > 0 ? (profit / totalRevenue) * 100 : 0;

                                return (
                                    <>
                                        {/* Card 1: Total Revenue */}
                                        <div 
                                            onClick={() => {
                                                if (isCN && refInvoiceId) {
                                                    navigate(`/workflows/editor/tax-invoice/${refInvoiceId}`);
                                                } else {
                                                    scrollToSection('section-order-lines', 'items');
                                                }
                                            }}
                                            style={{ 
                                                background: 'linear-gradient(135deg, #ffffff 0%, #f0f7ff 100%)', 
                                                padding: '24px 22px', 
                                                borderRadius: '24px', 
                                                border: '1.5px solid #dbeafe', 
                                                boxShadow: '0 10px 25px rgba(59, 130, 246, 0.05)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                justifyContent: 'space-between',
                                                transition: 'all 0.25s ease',
                                                cursor: 'pointer',
                                                position: 'relative'
                                            }}
                                            onMouseEnter={(e) => {
                                                e.currentTarget.style.transform = 'translateY(-4px)';
                                                e.currentTarget.style.boxShadow = '0 16px 32px rgba(59, 130, 246, 0.15)';
                                                e.currentTarget.style.borderColor = '#93c5fd';
                                            }}
                                            onMouseLeave={(e) => {
                                                e.currentTarget.style.transform = 'translateY(0)';
                                                e.currentTarget.style.boxShadow = '0 10px 25px rgba(59, 130, 246, 0.05)';
                                                e.currentTarget.style.borderColor = '#dbeafe';
                                            }}
                                            title={isCN ? `Invoice Amount #${refInvoiceNo || ''}` : "Click to jump to Order Lines & Revenue breakdown"}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#3b82f6', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                        <span>Total Revenue</span>
                                                        {isCN && (
                                                            <span style={{ fontSize: '0.68rem', background: '#dbeafe', color: '#1e40af', padding: '1px 6px', borderRadius: '6px', fontWeight: 700, textTransform: 'none' }}>
                                                                {refInvoiceNo ? `Inv #${refInvoiceNo}` : 'Invoice'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#1e3a8a' }}>
                                                        {formData.currency} {totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                    </div>
                                                </div>
                                                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6' }}>
                                                    <TrendingUp size={24} />
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', color: '#2563eb', fontWeight: 700, marginTop: '12px', paddingTop: '8px', borderTop: '1px dashed #dbeafe' }}>
                                                <span>{isCN && refInvoiceId ? `View Invoice #${refInvoiceNo || ''}` : 'Jump to Order Lines'}</span>
                                                <ArrowDownRight size={13} />
                                            </div>
                                        </div>

                                        {/* Card 2: Total Expenses */}
                                        <div 
                                            onClick={() => scrollToSection('section-supplier-ledger', 'items')}
                                            style={{ 
                                                background: 'linear-gradient(135deg, #ffffff 0%, #fff1f2 100%)', 
                                                padding: '24px 22px', 
                                                borderRadius: '24px', 
                                                border: '1.5px solid #fecdd3', 
                                                boxShadow: '0 10px 25px rgba(244, 63, 94, 0.05)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                justifyContent: 'space-between',
                                                transition: 'all 0.25s ease',
                                                cursor: 'pointer',
                                                position: 'relative'
                                            }}
                                            onMouseEnter={(e) => {
                                                e.currentTarget.style.transform = 'translateY(-4px)';
                                                e.currentTarget.style.boxShadow = '0 16px 32px rgba(244, 63, 94, 0.15)';
                                                e.currentTarget.style.borderColor = '#fda4af';
                                            }}
                                            onMouseLeave={(e) => {
                                                e.currentTarget.style.transform = 'translateY(0)';
                                                e.currentTarget.style.boxShadow = '0 10px 25px rgba(244, 63, 94, 0.05)';
                                                e.currentTarget.style.borderColor = '#fecdd3';
                                            }}
                                            title="Click to jump to Supplier Ledger & Expenses"
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#f43f5e', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                        <span>Total Expenses</span>
                                                        {creditNoteAmount > 0 && (
                                                            <span style={{ fontSize: '0.68rem', background: '#ffe4e6', color: '#9f1239', padding: '1px 6px', borderRadius: '6px', fontWeight: 700, textTransform: 'none' }}>
                                                                + CN {formData.currency} {creditNoteAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#9f1239' }}>
                                                        {formData.currency} {totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                    </div>
                                                </div>
                                                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#fff1f2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f43f5e' }}>
                                                    <TrendingDown size={24} />
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.72rem', color: '#e11d48', fontWeight: 700, marginTop: '12px', paddingTop: '8px', borderTop: '1px dashed #fecdd3' }}>
                                                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    <span>{creditNoteAmount > 0 ? `Bills (${formData.currency} ${rawExpenses.toLocaleString(undefined, { minimumFractionDigits: 2 })}) + CN` : 'Jump to Supplier Ledger'}</span>
                                                    <ArrowDownRight size={13} />
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setExpenseModal({ isOpen: true, data: null });
                                                    }}
                                                    style={{
                                                        background: '#ffe4e6',
                                                        border: '1px solid #fecdd3',
                                                        color: '#9f1239',
                                                        borderRadius: '6px',
                                                        padding: '2px 8px',
                                                        fontSize: '0.68rem',
                                                        fontWeight: 800,
                                                        cursor: 'pointer'
                                                    }}
                                                    title="Quick Add Expense"
                                                >
                                                    + Add Bill
                                                </button>
                                            </div>
                                        </div>

                                        {/* Card 3: Gross Profit */}
                                        <div 
                                            onClick={() => scrollToSection('section-payments', 'items')}
                                            style={{ 
                                                background: `linear-gradient(135deg, #ffffff 0%, ${profit >= 0 ? '#f0fdf4' : '#fff1f2'} 100%)`, 
                                                padding: '24px 22px', 
                                                borderRadius: '24px', 
                                                border: `1.5px solid ${profit >= 0 ? '#bbf7d0' : '#fecdd3'}`, 
                                                boxShadow: `0 10px 25px ${profit >= 0 ? 'rgba(34, 197, 94, 0.05)' : 'rgba(244, 63, 94, 0.05)'}`,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                justifyContent: 'space-between',
                                                transition: 'all 0.25s ease',
                                                cursor: 'pointer'
                                            }}
                                            onMouseEnter={(e) => {
                                                e.currentTarget.style.transform = 'translateY(-4px)';
                                                e.currentTarget.style.boxShadow = `0 16px 32px ${profit >= 0 ? 'rgba(34, 197, 94, 0.15)' : 'rgba(244, 63, 94, 0.15)'}`;
                                                e.currentTarget.style.borderColor = profit >= 0 ? '#86efac' : '#fda4af';
                                            }}
                                            onMouseLeave={(e) => {
                                                e.currentTarget.style.transform = 'translateY(0)';
                                                e.currentTarget.style.boxShadow = `0 10px 25px ${profit >= 0 ? 'rgba(34, 197, 94, 0.05)' : 'rgba(244, 63, 94, 0.05)'}`;
                                                e.currentTarget.style.borderColor = profit >= 0 ? '#bbf7d0' : '#fecdd3';
                                            }}
                                            title="Click to jump to Payments & GST position"
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: profit >= 0 ? '#10b981' : '#f43f5e', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>Gross Profit</div>
                                                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: profit >= 0 ? '#14532d' : '#9f1239' }}>
                                                        {formData.currency} {profit.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                    </div>
                                                </div>
                                                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: profit >= 0 ? '#f0fdf4' : '#fff1f2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: profit >= 0 ? '#10b981' : '#f43f5e' }}>
                                                    <Calculator size={24} />
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', color: profit >= 0 ? '#059669' : '#e11d48', fontWeight: 700, marginTop: '12px', paddingTop: '8px', borderTop: `1px dashed ${profit >= 0 ? '#bbf7d0' : '#fecdd3'}` }}>
                                                <span>Jump to Net Profit & GST</span>
                                                <ArrowDownRight size={13} />
                                            </div>
                                        </div>

                                        {/* Card 4: Profit Margin */}
                                        <div 
                                            onClick={() => scrollToSection('section-payments', 'items')}
                                            style={{ 
                                                background: `linear-gradient(135deg, #ffffff 0%, ${profit >= 0 ? '#f0fdfa' : '#fff7ed'} 100%)`, 
                                                padding: '24px 22px', 
                                                borderRadius: '24px', 
                                                border: `1.5px solid ${profit >= 0 ? '#ccfbf1' : '#ffedd5'}`, 
                                                boxShadow: `0 10px 25px ${profit >= 0 ? 'rgba(20, 184, 166, 0.05)' : 'rgba(249, 115, 22, 0.05)'}`,
                                                display: 'flex',
                                                flexDirection: 'column',
                                                justifyContent: 'space-between',
                                                transition: 'all 0.25s ease',
                                                cursor: 'pointer'
                                            }}
                                            onMouseEnter={(e) => {
                                                e.currentTarget.style.transform = 'translateY(-4px)';
                                                e.currentTarget.style.boxShadow = `0 16px 32px ${profit >= 0 ? 'rgba(20, 184, 166, 0.15)' : 'rgba(249, 115, 22, 0.15)'}`;
                                                e.currentTarget.style.borderColor = profit >= 0 ? '#99f6e4' : '#fed7aa';
                                            }}
                                            onMouseLeave={(e) => {
                                                e.currentTarget.style.transform = 'translateY(0)';
                                                e.currentTarget.style.boxShadow = `0 10px 25px ${profit >= 0 ? 'rgba(20, 184, 166, 0.05)' : 'rgba(249, 115, 22, 0.05)'}`;
                                                e.currentTarget.style.borderColor = profit >= 0 ? '#ccfbf1' : '#ffedd5';
                                            }}
                                            title="Click to jump to Financial Analysis"
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <div>
                                                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: profit >= 0 ? '#14b8a6' : '#f97316', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>Profit Margin</div>
                                                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: profit >= 0 ? '#0f766e' : '#9a3412' }}>
                                                        {margin.toFixed(1)}%
                                                    </div>
                                                </div>
                                                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: profit >= 0 ? '#f0fdfa' : '#fff7ed', display: 'flex', alignItems: 'center', justifyContent: 'center', color: profit >= 0 ? '#14b8a6' : '#f97316' }}>
                                                    <Percent size={24} />
                                                </div>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', color: profit >= 0 ? '#0d9488' : '#ea580c', fontWeight: 700, marginTop: '12px', paddingTop: '8px', borderTop: `1px dashed ${profit >= 0 ? '#ccfbf1' : '#ffedd5'}` }}>
                                                <span>Jump to Analytics Dashboard</span>
                                                <ArrowDownRight size={13} />
                                            </div>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                </div>

                {/* Smart Document Upload Component (Embedded) */}
                <div id="section-gallery" style={{ marginBottom: '24px' }}>
                    <SmartUploadPanel 
                        isOpen={true}
                        embedded={true}
                        documentType={formData.document_type || "Job Documentation"}
                        accept="*/*"
                        activeFolderId={formData.drive_folder_id || formData.gdrive_folder_id || '1Bui_mkB4d3Ae9Ll-3UHlWXYAauJz-d3w'}
                        activeFolderName={`${formData.assigned_job_no || formData.document_no || 'Job'} > Photos & Gallery`}
                        runningEnquiryNo={formData.assigned_job_no || formData.document_no || null}
                        onSelect={async (file, metadata) => {
                            if (!file) return;
                            const loadToast = toast.loading(`Uploading ${file.name || 'document'} to Google Drive...`);
                            try {
                                let targetId = metadata?.targetFolder?.id || metadata?.targetFolder?.folderId;
                                let targetName = metadata?.targetFolder?.name || metadata?.targetFolder?.label || 'Photos & Gallery';
                                const token = getStoredToken();
                                if (!token) {
                                    toast.dismiss(loadToast);
                                    toast.error('Google Drive is not authenticated. Please connect Google Drive first.');
                                    return;
                                }

                                if (!targetId) {
                                    const rootId = await ensureJobFolder();
                                    if (rootId) {
                                        targetId = await getOrCreateFolder(token, 'Photos & Gallery', rootId);
                                    } else {
                                        targetId = formData.drive_folder_id || formData.gdrive_folder_id || '1Bui_mkB4d3Ae9Ll-3UHlWXYAauJz-d3w';
                                    }
                                }

                                if (file.isGoogleDrive) {
                                    await copyFile(token, file.id, targetId);
                                } else {
                                    await uploadFileToDrive(token, file, { 
                                        folderId: targetId, 
                                        title: file.name 
                                    });
                                }

                                toast.dismiss(loadToast);
                                toast.success(`Saved "${file.name}" to Google Drive [${targetName}]!`);
                                if (typeof fetchExplorerFiles === 'function') {
                                    fetchExplorerFiles();
                                }
                            } catch (err) {
                                toast.dismiss(loadToast);
                                console.error('Drive upload failed:', err);
                                toast.error('Upload failed: ' + (err.message || 'Error uploading file'));
                            }
                        }}
                    />
                </div>

                {/* Header Info Panel */}
                <div className="glass-panel header-panel">
                    <div className="input-grid">
                        <div className="col-left">
                            <div className="form-item">
                                <label><User size={14} /> {formData.document_type === 'Purchase Order' ? 'Supplier' : 'Customer'}</label>
                                <div style={{ position: 'relative' }}>
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        <SearchableSelect 
                                            options={(() => {
                                                const filtered = partners.filter(p => formData.document_type !== 'Purchase Order' || (p.types && p.types.includes('Supplier')) || p.category === 'Supplier');
                                                const unique = [];
                                                const seen = new Set();

                                                // Ensure loaded partner is included in options if partner_id is set
                                                const docPartner = formData.partners && (Array.isArray(formData.partners) ? formData.partners[0] : formData.partners);
                                                if (formData.partner_id && docPartner && (docPartner.id === formData.partner_id || !filtered.some(p => p.id === formData.partner_id))) {
                                                    const partnerObj = { ...docPartner, id: formData.partner_id };
                                                    unique.push(partnerObj);
                                                    seen.add((partnerObj.name || '').trim().toLowerCase());
                                                }

                                                filtered.forEach(p => {
                                                    const key = (p.name || '').trim().toLowerCase();
                                                    if (key && !seen.has(key)) {
                                                        seen.add(key);
                                                        unique.push(p);
                                                    }
                                                });
                                                return unique;
                                            })()}
                                            value={formData.partner_id}
                                            fallbackLabel={formData.partners?.name || (Array.isArray(formData.partners) ? formData.partners[0]?.name : '') || ''}
                                            onChange={handleHeaderChange}
                                            name="partner_id"
                                            placeholder={`Choose ${formData.document_type === 'Purchase Order' ? 'supplier' : 'partner'}...`}
                                            className="flex-1"
                                            onAddNew={(typedName) => setModal({
                                                isOpen: true,
                                                type: 'partner_id',
                                                mode: 'add',
                                                initialData: {
                                                    name: typeof typedName === 'string' ? typedName.trim() : '',
                                                    types: [formData.document_type === 'Purchase Order' ? 'Supplier' : 'Customer']
                                                }
                                            })}
                                            addNewText={formData.document_type === 'Purchase Order' ? "Add New Supplier" : "Add New Customer"}
                                        />
                                        {formData.partner_id && (
                                            <>
                                                <button 
                                                    className="icon-btn" 
                                                    onClick={() => handleEditMaster('partner_id')} 
                                                    style={{ padding: '8px', background: '#f8fafc' }}
                                                    title="Edit Customer (Opens full form in new window)"
                                                >
                                                    <Pencil size={16} />
                                                </button>
                                                <button 
                                                    className="icon-btn" 
                                                    onClick={handleOpenPartnerVault} 
                                                    style={{ padding: '8px', background: '#e0e7ff', color: '#4338ca' }}
                                                    title={`Open Partner Vault Folder (${formData.partners?.name || 'Customer'})`}
                                                >
                                                    <FolderOpen size={16} />
                                                </button>
                                            </>
                                        )}
                                        <button 
                                            className="icon-btn" 
                                            onClick={() => setModal({
                                                isOpen: true,
                                                type: 'partner_id',
                                                mode: 'add',
                                                initialData: {
                                                    name: '',
                                                    types: [formData.document_type === 'Purchase Order' ? 'Supplier' : 'Customer']
                                                }
                                            })} 
                                            style={{ padding: '8px', background: '#f8fafc' }}
                                            title="Add New Partner"
                                        >
                                            <Plus size={16} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="form-item">
                                <label><MoreHorizontal size={14} /> Contact Person</label>
                                <div style={{ position: 'relative' }}>
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        <select className="form-select" name="contact_id" value={formData.contact_id} onChange={handleHeaderChange} style={{ flex: 1 }}>
                                            <option value="">Choose contact...</option>
                                            <option value="ADD_NEW" style={{ fontWeight: 700, color: 'var(--accent)' }}>+ Add New Contact</option>
                                            {(() => {
                                                const docPartner = formData.partners && (Array.isArray(formData.partners) ? formData.partners[0] : formData.partners);
                                                const selectedPartner = partners.find(p => p.id === formData.partner_id) || docPartner;
                                                const selectedPartnerName = selectedPartner?.name;

                                                const docContact = formData.contacts && (Array.isArray(formData.contacts) ? formData.contacts[0] : formData.contacts);
                                                const contactPool = [...contacts];
                                                if (docContact && !contactPool.some(c => c.id === docContact.id)) {
                                                    contactPool.unshift(docContact);
                                                }

                                                return contactPool
                                                    .filter(c => {
                                                        if (!formData.partner_id) return false;
                                                        // Always keep the currently selected contact so it is never dropped from the select dropdown
                                                        if (formData.contact_id && c.id === formData.contact_id) return true;
                                                        const cPartnerId = c.partnerId || c.partner_id;
                                                        if (cPartnerId === formData.partner_id) return true;
                                                        if (selectedPartnerName) {
                                                            const contactPartner = partners.find(p => p.id === cPartnerId);
                                                            return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === selectedPartnerName.trim().toLowerCase();
                                                        }
                                                        return false;
                                                    })
                                                    .map(c => {
                                                        const cPartnerId = c.partnerId || c.partner_id;
                                                        const pName = partners.find(p => p.id === cPartnerId)?.name || (cPartnerId === formData.partner_id ? selectedPartnerName : '');
                                                        return <option key={c.id} value={c.id}>{c.name} {pName ? `(${pName})` : ''}</option>;
                                                    });
                                            })()}
                                        </select>
                                        {formData.contact_id && (
                                            <button 
                                                className="icon-btn" 
                                                onClick={() => handleEditMaster('contact_id')} 
                                                style={{ padding: '8px', background: '#f8fafc' }}
                                                title="Edit Contact (Opens in new window)"
                                            >
                                                <Pencil size={16} />
                                            </button>
                                        )}
                                        <button 
                                            className="icon-btn" 
                                            onClick={() => {
                                                if (formData.partner_id) {
                                                    window.open(`/partners/${formData.partner_id}?action=add_contact`, '_blank');
                                                } else {
                                                    window.open('/partners/new', '_blank');
                                                }
                                            }} 
                                            style={{ padding: '8px', background: '#f8fafc' }}
                                            title="Add New Contact (Opens in new window)"
                                        >
                                            <Plus size={16} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="form-item">
                                <label><FileText size={14} /> {formData.document_type === 'Credit Note' ? 'Reference Invoice No' : 'Customer Reference'}</label>
                                <input 
                                    type="text" 
                                    className="form-input" 
                                    name="customer_ref" 
                                    value={formData.customer_ref} 
                                    onChange={handleHeaderChange} 
                                    placeholder={formData.document_type === 'Credit Note' ? "Reference Invoice No (e.g. INV-2409001)" : "Customer's PO or Ref No."} 
                                />
                            </div>
                            <div className="form-item">
                                <label><FileText size={14} /> Subject / Project Name</label>
                                <input type="text" className="form-input" name="subject" value={formData.subject} onChange={handleHeaderChange} placeholder="What is this for?" />
                            </div>
                            <div className="form-item">
                                <label><User size={14} /> Salesperson (Assigned)</label>
                                <select 
                                    className="form-select" 
                                    name="salesperson_name" 
                                    value={formData.salesperson_name} 
                                    onChange={(e) => {
                                        const selected = staff.find(s => s.full_name === e.target.value);
                                        if (selected) {
                                            setFormData(prev => ({
                                                ...prev,
                                                salesperson_name: selected.full_name,
                                                salesperson_phone: selected.phone || '',
                                                salesperson_email: selected.professional_email || selected.email || ''
                                            }));
                                        } else {
                                            handleHeaderChange(e);
                                        }
                                    }}
                                >
                                    <option value="">-- Choose Salesperson --</option>
                                    {staff.map(s => (
                                        <option key={s.id} value={s.full_name}>{s.full_name} ({s.designation || 'Staff'})</option>
                                    ))}
                                </select>
                            </div>

                            {(formData.document_type === 'Job' || formData.is_job) && (
                                <>
                                    <div className="form-item" style={{ marginTop: '16px' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                                            Job Major Category
                                        </label>
                                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                            <select 
                                                className="form-select" 
                                                value={formData.delivery_verification?.job_major || ''} 
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        delivery_verification: {
                                                            ...(prev.delivery_verification || {}),
                                                            job_major: val
                                                        }
                                                    }));
                                                }}
                                                style={{ flex: 1 }}
                                            >
                                                <option value="">-- Choose Job Major --</option>
                                                {getJobMajorOptions().map(opt => (
                                                    <option key={opt} value={opt}>{opt}</option>
                                                ))}
                                                <option value="Other">Other / Custom...</option>
                                            </select>
                                            <button 
                                                type="button"
                                                className="icon-btn" 
                                                onClick={() => setModal({ isOpen: true, type: 'job_major' })}
                                                style={{ padding: '8px', background: '#f8fafc' }}
                                                title="Add New Job Major Category"
                                            >
                                                <Plus size={16} />
                                            </button>
                                        </div>
                                    </div>

                                    {formData.delivery_verification?.job_major === 'Other' && (
                                        <div className="form-item" style={{ marginTop: '12px' }}>
                                            <label style={{ fontWeight: 600 }}>Custom Job Major</label>
                                            <input 
                                                type="text" 
                                                className="form-input" 
                                                value={formData.delivery_verification?.job_major_custom || ''} 
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        delivery_verification: {
                                                            ...(prev.delivery_verification || {}),
                                                            job_major_custom: val
                                                        }
                                                    }));
                                                }}
                                                placeholder="Enter custom job major category"
                                            />
                                        </div>
                                    )}

                                    <div className="form-item" style={{ marginTop: '16px' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                                            Job Description (for search)
                                        </label>
                                        <div style={{ background: '#fff', borderRadius: '12px', padding: '8px', border: '1px solid #e2e8f0' }}>
                                            <RichTextEditor 
                                                value={formData.delivery_verification?.job_description || ''} 
                                                onChange={(val) => {
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        delivery_verification: {
                                                            ...(prev.delivery_verification || {}),
                                                            job_description: val
                                                        }
                                                    }));
                                                }}
                                                placeholder="Detailed description of the job for future search"
                                                height="120px"
                                            />
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="col-right">
                            {(formData.is_job || ['Job', 'Order Acknowledgment', 'Delivery Order', 'Packing List', 'Proforma Invoice', 'Tax Invoice', 'Certificate', 'Service Report'].includes(formData.document_type) || formData.assigned_job_no) && (
                                <div className="form-item" style={{ background: '#f0fdf4', padding: '12px', borderRadius: '8px', border: '1px solid #bbf7d0', marginBottom: '16px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <label style={{ color: '#166534', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                                            <Package size={14} /> Assigned Job Number
                                        </label>
                                        {formData.assigned_job_no && formData.document_type === 'Quotation' && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (window.confirm(`Unlink this quotation from Job ${formData.assigned_job_no}? It will become a standalone quotation.`)) {
                                                        setFormData(prev => ({ ...prev, assigned_job_no: '' }));
                                                    }
                                                }}
                                                style={{ fontSize: '10px', background: '#ef4444', color: '#fff', border: 'none', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer', fontWeight: 700 }}
                                                title="Unlink from this Job Suite"
                                            >
                                                Clear / Unlink Job
                                            </button>
                                        )}
                                    </div>
                                    <input 
                                        type="text" 
                                        className="form-input" 
                                        style={{ 
                                            fontSize: '1.2rem', 
                                            fontWeight: 800, 
                                            color: '#15803d', 
                                            background: '#ffffff', 
                                            border: '1px solid #86efac',
                                            borderRadius: '6px',
                                            padding: '4px 8px',
                                            marginTop: '6px',
                                            width: '100%',
                                            boxSizing: 'border-box'
                                        }} 
                                        value={formData.assigned_job_no || ''} 
                                        onChange={(e) => setFormData(prev => ({ ...prev, assigned_job_no: e.target.value }))}
                                        placeholder="e.g. CEL-2605-6059"
                                    />
                                    { (formData.drive_folder_id || formData.gdrive_folder_id) ? (
                                        <div style={{ marginTop: '8px' }}>
                                            <a 
                                                href={`https://drive.google.com/drive/folders/${formData.drive_folder_id || formData.gdrive_folder_id}`} 
                                                target="_blank" 
                                                rel="noreferrer" 
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    fontSize: '0.8rem',
                                                    fontWeight: 600,
                                                    color: '#fff',
                                                    background: '#16a34a',
                                                    padding: '6px 12px',
                                                    borderRadius: '6px',
                                                    textDecoration: 'none',
                                                    transition: 'background 0.2s',
                                                    boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                                                }}
                                                onMouseOver={(e) => e.currentTarget.style.background = '#15803d'}
                                                onMouseOut={(e) => e.currentTarget.style.background = '#16a34a'}
                                            >
                                                <Folder size={14} /> Open Project Folder (Google Drive)
                                            </a>
                                        </div>
                                    ) : (
                                        <div style={{ fontSize: '0.7rem', color: '#166534', marginTop: '6px', fontStyle: 'italic' }}>
                                            Folder will be provisioned on save.
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="form-item">
                                <label>Date</label>
                                <input type="date" className="form-input" name="issue_date" value={formData.issue_date} onChange={handleHeaderChange} />
                            </div>
                            <div className="form-item">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <label>Expiration / Due Date</label>
                                    {formData.payment_terms && (
                                        <button 
                                            type="button" 
                                            onClick={() => {
                                                const synced = calculateDueDateFromTerms(formData.issue_date, formData.payment_terms);
                                                setFormData(prev => ({ ...prev, expiry_date: synced }));
                                                toast.success(`Due Date synced: ${synced}`);
                                            }}
                                            style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', padding: 0 }}
                                            title="Click to recalculate: Date + Payment Terms = Due Date"
                                        >
                                            <RefreshCw size={11} /> Sync with Terms
                                        </button>
                                    )}
                                </div>
                                <input type="date" className="form-input" name="expiry_date" value={formData.expiry_date} onChange={handleHeaderChange} />
                                {formData.payment_terms && (
                                    <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '3px' }}>
                                        Formula: Date + <strong>{formData.payment_terms}</strong> = {formData.expiry_date || 'N/A'}
                                    </div>
                                )}
                            </div>
                            <div className="form-item">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <label><Ship size={14} /> Vessel / Service Location</label>
                                </div>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <div style={{ flex: 1, display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        <select 
                                            className="form-select" 
                                            name="vessel_id" 
                                            value={formData.vessel_id} 
                                            onChange={(e) => {
                                                if (e.target.value === 'ADD_NEW') {
                                                    setModal({ isOpen: true, type: 'vessel_id' });
                                                } else {
                                                    handleHeaderChange(e);
                                                }
                                            }} 
                                            style={{ width: '100%' }}
                                        >
                                            <option value="">[Vessel]</option>
                                            <option value="ADD_NEW" style={{ fontWeight: 700, color: 'var(--accent)' }}>+ Add New Vessel</option>
                                            {vessels.map(v => <option key={v.id} value={v.id}>{v.vessel_name}</option>)}
                                        </select>
                                        {formData.vessel_id && (
                                            <button 
                                                className="icon-btn"
                                                onClick={() => handleEditMaster('vessel_id')}
                                                style={{ padding: '8px', background: '#f8fafc' }}
                                                title="Edit Vessel"
                                            >
                                                <Pencil size={16} />
                                            </button>
                                        )}
                                        {formData.vessel_id && (
                                            <a 
                                                href={`https://www.google.com/search?q=${encodeURIComponent((vessels.find(v => v.id === formData.vessel_id)?.vessel_name || '') + ' vessel')}`} 
                                                target="_blank" 
                                                rel="noopener noreferrer"
                                                className="btn btn-sm btn-secondary"
                                                style={{ padding: '8px', color: '#6366f1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                                title="Search Vessel on Google"
                                            >
                                                <Search size={16} />
                                            </a>
                                        )}
                                    </div>
                                    <div style={{ flex: 1, display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        <select 
                                            className="form-select" 
                                            name="work_location_id" 
                                            value={formData.work_location_id} 
                                            onChange={(e) => {
                                                if (e.target.value === 'ADD_NEW') {
                                                    setModal({ isOpen: true, type: 'work_location_id' });
                                                } else {
                                                    handleHeaderChange(e);
                                                }
                                            }} 
                                            style={{ width: '100%' }}
                                        >
                                            <option value="">[Workplace]</option>
                                            <option value="ADD_NEW" style={{ fontWeight: 700, color: 'var(--accent)' }}>+ Add New Workplace</option>
                                            {workLocations.map(l => <option key={l.id} value={l.id}>{l.location_name}</option>)}
                                        </select>
                                        {formData.work_location_id && (
                                            <button 
                                                className="icon-btn"
                                                onClick={() => handleEditMaster('work_location_id')}
                                                style={{ padding: '8px', background: '#f8fafc' }}
                                                title="Edit Workplace"
                                            >
                                                <Pencil size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                            
                            {(['Delivery Order', 'Packing List', 'Job'].includes(formData.document_type) || formData.is_job) && (
                                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '16px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Truck size={14} color="#3b82f6" /> Delivery Details
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        <textarea 
                                            className="form-input" 
                                            rows={2}
                                            name="delivery_verification.delivery_address" 
                                            value={formData.delivery_verification?.delivery_address || ''} 
                                            onChange={handleHeaderChange} 
                                            placeholder="Delivery Address / Destination" 
                                            style={{ fontSize: '12px', padding: '6px 10px', resize: 'vertical' }}
                                        />
                                        <input 
                                            type="text" 
                                            className="form-input" 
                                            name="delivery_verification.delivery_pic" 
                                            value={formData.delivery_verification?.delivery_pic || ''} 
                                            onChange={handleHeaderChange} 
                                            placeholder="Person in Charge (PIC) / Contact Person / Phone / Email" 
                                            style={{ fontSize: '12px', padding: '6px 10px' }}
                                        />
                                    </div>
                                </div>
                            )}

                             <div className="form-item">
                                <label>Currency</label>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <select className="form-select" name="currency" value={formData.currency} onChange={handleHeaderChange} style={{ flex: 1 }}>
                                        <option value="SGD">SGD - Singapore Dollar</option>
                                        <option value="USD">USD - US Dollar</option>
                                        <option value="EUR">EUR - Euro</option>
                                        <option value="GBP">GBP - British Pound</option>
                                        <option value="INR">INR - Indian Rupee</option>
                                        <option value="MYR">MYR - Malaysian Ringgit</option>
                                        <option value="JPY">JPY - Japanese Yen</option>
                                        <option value="CHF">CHF - Swiss Franc</option>
                                        <option value="CAD">CAD - Canadian Dollar</option>
                                        <option value="AUD">AUD - Australian Dollar</option>
                                        <option value="CNY">CNY - Chinese Yuan</option>
                                        <option value="HKD">HKD - Hong Kong Dollar</option>
                                        <option value="NZD">NZD - New Zealand Dollar</option>
                                        <option value="KRW">KRW - South Korean Won</option>
                                        <option value="AED">AED - UAE Dirham</option>
                                        <option value="SAR">SAR - Saudi Riyal</option>
                                        <option value="THB">THB - Thai Baht</option>
                                        <option value="IDR">IDR - Indonesian Rupiah</option>
                                        <option value="PHP">PHP - Philippine Peso</option>
                                        <option value="VND">VND - Vietnamese Dong</option>
                                    </select>
                                    {formData.currency !== 'SGD' && (
                                        <div style={{ position: 'relative', width: '120px' }}>
                                            <input 
                                                type="number" 
                                                className="form-input" 
                                                name="exchange_rate" 
                                                value={formData.exchange_rate} 
                                                onChange={handleHeaderChange} 
                                                placeholder="Rate" 
                                                step="0.0001"
                                                title="Exchange rate to SGD"
                                            />
                                            <button 
                                                onClick={handleAiFetchExchangeRate} 
                                                disabled={isFetchingRate}
                                                style={{ 
                                                    position: 'absolute', 
                                                    right: '4px', 
                                                    top: '50%', 
                                                    transform: 'translateY(-50%)',
                                                    background: 'none',
                                                    border: 'none',
                                                    color: 'var(--accent)',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    padding: '4px'
                                                }}
                                            >
                                                {isFetchingRate ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {formData.currency !== 'SGD' && (
                                    <div style={{ fontSize: '10px', color: 'var(--text-secondary)', marginTop: '4px', fontWeight: 600 }}>
                                        1 {formData.currency} = {formData.exchange_rate} SGD
                                    </div>
                                )}
                            </div>

                            <div className="form-item">
                                <label>Payment Terms</label>
                                <select 
                                    className="form-select" 
                                    name="payment_terms_select" 
                                    value={formData.payment_terms && !['COD', 'Immediate', '7 Days', '14 Days', '30 Days', '60 Days', '90 Days', 'Advance Payment', '50% on Order and 50% on COD'].includes(formData.payment_terms) ? "CUSTOM" : (formData.payment_terms || "")} 
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        const newTerms = val === "CUSTOM" ? "50% Advance, Balance COD" : val;
                                        setFormData(prev => ({ 
                                            ...prev, 
                                            payment_terms: newTerms,
                                            expiry_date: calculateDueDateFromTerms(prev.issue_date, newTerms)
                                        }));
                                    }}
                                >
                                    <option value="">-- Select Payment Terms --</option>
                                    <option value="COD">COD - Cash on Delivery</option>
                                    <option value="Immediate">Immediate / Cash</option>
                                    <option value="7 Days">7 Days</option>
                                    <option value="14 Days">14 Days</option>
                                    <option value="30 Days">30 Days</option>
                                    <option value="60 Days">60 Days</option>
                                    <option value="90 Days">90 Days</option>
                                    <option value="Advance Payment">Advance Payment</option>
                                    <option value="50% on Order and 50% on COD">50% on Order and 50% on COD</option>
                                    <option value="CUSTOM">Custom...</option>
                                </select>
                                
                                {formData.payment_terms && !['COD', 'Immediate', '7 Days', '14 Days', '30 Days', '60 Days', '90 Days', 'Advance Payment', '50% on Order and 50% on COD'].includes(formData.payment_terms) && (
                                    <input 
                                        type="text" 
                                        className="form-input" 
                                        name="payment_terms" 
                                        value={formData.payment_terms} 
                                        onChange={(e) => {
                                            const newTerms = e.target.value;
                                            setFormData(prev => ({ 
                                                ...prev, 
                                                payment_terms: newTerms,
                                                expiry_date: calculateDueDateFromTerms(prev.issue_date, newTerms)
                                            }));
                                        }}
                                        placeholder="e.g. 50% Advance, Balance COD or 45 Days"
                                        style={{ marginTop: '8px', fontSize: '12px' }}
                                    />
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Main Action Tabs */}
                <div className="tab-container" id="section-order-lines">
                    <button className={`tab tab-items ${activeTab === 'items' ? 'active' : ''}`} onClick={() => setActiveTab('items')}>
                        <Package size={16} /> Order Lines
                    </button>
                    <button className={`tab tab-other ${activeTab === 'other' ? 'active' : ''}`} onClick={() => setActiveTab('other')}>
                        <CreditCard size={16} /> PO & Reference Info
                    </button>
                </div>

                {activeTab === 'items' && (
                    <div className="items-editor" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                        <div className="items-editor">
                        <table className="editor-table">
                            <thead>
                                <tr>
                                    <th style={{ width: formData.document_type === 'Enquiry' ? '70%' : '40%' }}>Product / Description</th>
                                    <th style={{ width: '8%' }}>Quantity</th>
                                    <th style={{ width: '12%' }}>Unit</th>
                                    {formData.document_type !== 'Enquiry' && (
                                        <>
                                            <th style={{ width: '12%' }}>Unit Price</th>
                                            <th style={{ width: '10%' }}>Taxes</th>
                                            <th style={{ width: '10%' }}>Amount</th>
                                        </>
                                    )}
                                    <th style={{ width: '8%' }}>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {lineItems.map((item, index) => (
                                    <tr key={item.id} className={item.is_section ? 'row-section' : item.is_note ? 'row-note' : ''}>
                                        <td style={{ position: 'relative' }}>
                                            {item.is_note ? (
                                                <textarea
                                                    className="table-input"
                                                    style={{ resize: 'vertical', minHeight: '40px' }}
                                                    value={item.description}
                                                    onChange={(e) => updateLineItem(index, 'description', e.target.value)}
                                                    placeholder="Note: e.g. Lead time 1 week"
                                                    rows={2}
                                                />
                                            ) : item.is_section ? (
                                                <textarea
                                                    className="table-input"
                                                    style={{ 
                                                        resize: 'none', 
                                                        height: '42px', 
                                                        minHeight: '42px',
                                                        overflow: 'hidden',
                                                        fontWeight: 700,
                                                        color: 'var(--accent)'
                                                    }}
                                                    value={item.description}
                                                    onChange={(e) => updateLineItem(index, 'description', e.target.value)}
                                                    placeholder="SECTION: e.g. Spare Parts"
                                                />
                                            ) : (
                                                <div style={{ position: 'relative', width: '100%' }}>
                                                    <textarea
                                                        className="table-input catalog-suggest-input"
                                                        style={{ 
                                                            resize: 'none', 
                                                            height: '42px', 
                                                            minHeight: '42px',
                                                            overflow: 'hidden',
                                                            whiteSpace: 'nowrap',
                                                            transition: 'height 0.2s ease, white-space 0.2s'
                                                        }}
                                                        value={item.description}
                                                        onChange={(e) => {
                                                            updateLineItem(index, 'description', e.target.value);
                                                            setActiveSuggestRow(index);
                                                            setHighlightedSuggestIndex(0);
                                                            if (document.activeElement === e.target) {
                                                                e.target.style.height = 'auto';
                                                                e.target.style.height = `${e.target.scrollHeight}px`;
                                                            }
                                                        }}
                                                        onFocus={(e) => {
                                                            e.target.style.whiteSpace = 'normal';
                                                            e.target.style.height = 'auto';
                                                            e.target.style.height = `${e.target.scrollHeight}px`;
                                                            setActiveSuggestRow(index);
                                                            setHighlightedSuggestIndex(0);
                                                        }}
                                                        onBlur={(e) => {
                                                            e.target.style.whiteSpace = 'nowrap';
                                                            e.target.style.height = '42px';
                                                            e.target.scrollTop = 0;
                                                        }}
                                                        onKeyDown={(e) => {
                                                            if (activeSuggestRow === index) {
                                                                const searchStr = (item.description || '').trim().toLowerCase();
                                                                const matching = (catalog || []).filter(cat => {
                                                                    if (!searchStr) return true;
                                                                    return (
                                                                        (cat.name && cat.name.toLowerCase().includes(searchStr)) ||
                                                                        (cat.specification && cat.specification.toLowerCase().includes(searchStr)) ||
                                                                        (cat.barcode && cat.barcode.toLowerCase().includes(searchStr)) ||
                                                                        (cat.stored_location && cat.stored_location.toLowerCase().includes(searchStr))
                                                                    );
                                                                }).slice(0, 30);

                                                                if (matching.length > 0) {
                                                                    if (e.key === 'ArrowDown') {
                                                                        e.preventDefault();
                                                                        setHighlightedSuggestIndex(prev => (prev + 1) % matching.length);
                                                                    } else if (e.key === 'ArrowUp') {
                                                                        e.preventDefault();
                                                                        setHighlightedSuggestIndex(prev => (prev - 1 + matching.length) % matching.length);
                                                                    } else if (e.key === 'Enter' && !e.shiftKey) {
                                                                        e.preventDefault();
                                                                        if (matching[highlightedSuggestIndex]) {
                                                                            handleSelectCatalogItemForLine(index, matching[highlightedSuggestIndex]);
                                                                        }
                                                                    } else if (e.key === 'Escape') {
                                                                        e.preventDefault();
                                                                        setActiveSuggestRow(null);
                                                                    }
                                                                }
                                                            }
                                                        }}
                                                        placeholder="Select product or enter description..."
                                                    />

                                                    {/* Database Catalog Autocomplete Popover */}
                                                    {activeSuggestRow === index && (
                                                        (() => {
                                                            const searchStr = (item.description || '').trim().toLowerCase();
                                                            const matching = (catalog || []).filter(cat => {
                                                                if (!searchStr) return true;
                                                                return (
                                                                    (cat.name && cat.name.toLowerCase().includes(searchStr)) ||
                                                                    (cat.specification && cat.specification.toLowerCase().includes(searchStr)) ||
                                                                    (cat.barcode && cat.barcode.toLowerCase().includes(searchStr)) ||
                                                                    (cat.stored_location && cat.stored_location.toLowerCase().includes(searchStr))
                                                                );
                                                            }).slice(0, 30);

                                                            if (matching.length === 0 && !searchStr) return null;

                                                            return (
                                                                <div 
                                                                    className="catalog-suggest-box"
                                                                    style={{
                                                                        position: 'absolute',
                                                                        top: 'calc(100% + 4px)',
                                                                        left: 0,
                                                                        minWidth: '380px',
                                                                        maxWidth: '520px',
                                                                        maxHeight: '300px',
                                                                        background: '#ffffff',
                                                                        borderRadius: '12px',
                                                                        border: '1px solid #cbd5e1',
                                                                        boxShadow: '0 12px 32px -4px rgba(15, 23, 42, 0.18), 0 4px 12px -2px rgba(15, 23, 42, 0.08)',
                                                                        zIndex: 9999,
                                                                        display: 'flex',
                                                                        flexDirection: 'column',
                                                                        overflow: 'hidden'
                                                                    }}
                                                                >
                                                                    {/* Header */}
                                                                    <div style={{
                                                                        padding: '8px 12px',
                                                                        background: '#f8fafc',
                                                                        borderBottom: '1px solid #e2e8f0',
                                                                        display: 'flex',
                                                                        alignItems: 'center',
                                                                        justifyContent: 'space-between',
                                                                        fontSize: '0.74rem',
                                                                        fontWeight: 700,
                                                                        color: '#475569'
                                                                    }}>
                                                                        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#1d4ed8' }}>
                                                                            <Package size={13} color="#2563eb" />
                                                                            Database Catalog ({matching.length} found{catalog.length ? ` / ${catalog.length} total` : ''})
                                                                        </span>
                                                                        <span style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 500 }}>
                                                                            Enter / Click to Auto-fill
                                                                        </span>
                                                                    </div>

                                                                    {/* List */}
                                                                    <div style={{ overflowY: 'auto', flex: 1, maxHeight: '230px' }}>
                                                                        {matching.length > 0 ? (
                                                                            matching.map((cat, mIdx) => {
                                                                                const isHighlighted = mIdx === highlightedSuggestIndex;
                                                                                return (
                                                                                    <div
                                                                                        key={cat.id || mIdx}
                                                                                        onMouseDown={(e) => {
                                                                                            e.preventDefault();
                                                                                            handleSelectCatalogItemForLine(index, cat);
                                                                                        }}
                                                                                        onMouseEnter={() => setHighlightedSuggestIndex(mIdx)}
                                                                                        style={{
                                                                                            padding: '8px 12px',
                                                                                            borderBottom: '1px solid #f1f5f9',
                                                                                            cursor: 'pointer',
                                                                                            background: isHighlighted ? '#eff6ff' : '#ffffff',
                                                                                            transition: 'background 0.1s ease',
                                                                                            display: 'flex',
                                                                                            alignItems: 'flex-start',
                                                                                            justifyContent: 'space-between',
                                                                                            gap: '10px'
                                                                                        }}
                                                                                    >
                                                                                        <div style={{ flex: 1, minWidth: 0 }}>
                                                                                            <div style={{ 
                                                                                                fontWeight: 700, 
                                                                                                fontSize: '0.84rem', 
                                                                                                color: isHighlighted ? '#1d4ed8' : '#1e293b',
                                                                                                display: 'flex',
                                                                                                alignItems: 'center',
                                                                                                gap: '6px'
                                                                                            }}>
                                                                                                <span>{cat.name}</span>
                                                                                                {cat.barcode && (
                                                                                                    <span style={{ fontSize: '0.68rem', background: '#f1f5f9', color: '#64748b', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                                                                                                        #{cat.barcode}
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                            {cat.specification && (
                                                                                                <div style={{ 
                                                                                                    fontSize: '0.73rem', 
                                                                                                    color: '#64748b', 
                                                                                                    marginTop: '2px', 
                                                                                                    whiteSpace: 'nowrap', 
                                                                                                    overflow: 'hidden', 
                                                                                                    textOverflow: 'ellipsis',
                                                                                                    maxWidth: '300px'
                                                                                                }}>
                                                                                                    {cat.specification}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
                                                                                            <span style={{ fontWeight: 800, fontSize: '0.82rem', color: '#16a34a' }}>
                                                                                                {formData.currency} {(parseFloat(cat.selling_price) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                                            </span>
                                                                                            <span style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 600 }}>
                                                                                                {cat.unit || cat.uom || 'UNIT(S)'}
                                                                                            </span>
                                                                                        </div>
                                                                                    </div>
                                                                                );
                                                                            })
                                                                        ) : (
                                                                            <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>
                                                                                No database items match "{item.description}". You can continue typing custom text.
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })()
                                                    )}
                                                </div>
                                            )}
                                            {!item.is_section && !item.is_note && (
                                                <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', width: '100%', marginTop: '4px' }}>
                                                    <textarea
                                                        className="table-textarea"
                                                        style={{ 
                                                            minHeight: '48px', 
                                                            height: 'auto',
                                                            resize: 'vertical',
                                                            borderBottom: '1px dashed #cbd5e1', 
                                                            paddingRight: '28px',
                                                            borderRadius: '4px',
                                                            padding: '4px'
                                                        }}
                                                        value={item.details || ''}
                                                        onChange={(e) => updateLineItem(index, 'details', e.target.value)}
                                                        placeholder="Add technical details, specifications..."
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setModalItemIndex(index);
                                                            setModalItemDetails(item.details || '');
                                                            setShowDetailsModal(true);
                                                        }}
                                                        style={{
                                                            position: 'absolute',
                                                            right: '4px',
                                                            top: '4px',
                                                            border: 'none',
                                                            background: 'rgba(255,255,255,0.8)',
                                                            cursor: 'pointer',
                                                            color: 'var(--accent)',
                                                            padding: '4px',
                                                            borderRadius: '4px',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                                                        }}
                                                        title="Edit in full screen modal"
                                                    >
                                                        <ExternalLink size={12} />
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                        <td>
                                            {!item.is_section && !item.is_note && (
                                                <input
                                                    type="number"
                                                    className="table-input center"
                                                    value={item.quantity}
                                                    onChange={(e) => updateLineItem(index, 'quantity', e.target.value)}
                                                />
                                            )}
                                        </td>
                                        <td>
                                            {!item.is_section && !item.is_note && (
                                                <select
                                                    className="table-input"
                                                    value={item.uom || 'UNIT(S)'}
                                                    onChange={(e) => updateLineItem(index, 'uom', e.target.value)}
                                                >
                                                    {ITEM_UNITS.map(unit => (
                                                        <option key={unit} value={unit}>{unit}</option>
                                                    ))}
                                                </select>
                                            )}
                                        </td>
                                        {formData.document_type !== 'Enquiry' && (
                                            <>
                                                <td>
                                                    {!item.is_section && !item.is_note && (
                                                        <input
                                                            type="number"
                                                            className="table-input right"
                                                            value={item.unit_price}
                                                            onChange={(e) => updateLineItem(index, 'unit_price', e.target.value)}
                                                        />
                                                    )}
                                                </td>
                                                <td className="center">
                                                    {!item.is_section && !item.is_note && (
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={item.tax_enabled !== false}
                                                                onChange={(e) => updateLineItem(index, 'tax_enabled', e.target.checked)}
                                                                title="Enable/Disable Tax"
                                                            />
                                                            <input
                                                                type="number"
                                                                className="table-input center"
                                                                style={{ width: '45px', padding: '4px' }}
                                                                value={item.tax_rate ?? 9}
                                                                onChange={(e) => updateLineItem(index, 'tax_rate', e.target.value)}
                                                                min="1" max="100"
                                                                disabled={item.tax_enabled === false}
                                                            /> %
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="right font-bold">
                                                    {formData.currency} {(parseFloat(item.amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                </td>
                                            </>
                                        )}
                                        <td className="center">
                                            <button className="del-btn" onClick={() => removeLineItem(index)}><Trash2 size={14} /></button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {/* Action Toolbar & Financial Summary Box (50% + 50% 2 Columns) */}
                        <div className="table-actions" style={{ 
                            display: 'grid', 
                            gridTemplateColumns: formData.document_type !== 'Enquiry' ? 'repeat(2, minmax(0, 1fr))' : '1fr', 
                            alignItems: 'start', 
                            gap: '24px', 
                            marginTop: '20px' 
                        }}>
                            {/* Left Side: Modern Action Toolbar (50% Column) */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
                                <div style={{ 
                                    display: 'flex', 
                                    flexWrap: 'wrap', 
                                    alignItems: 'center', 
                                    gap: '10px', 
                                    background: '#ffffff', 
                                    padding: '12px 16px', 
                                    borderRadius: '14px', 
                                    border: '1px solid #e2e8f0',
                                    boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
                                }}>
                                    {/* Primary Add Product */}
                                    <button 
                                        type="button"
                                        className="add-btn" 
                                        onClick={() => addLineItem('item')}
                                        style={{ 
                                            display: 'inline-flex', 
                                            alignItems: 'center', 
                                            gap: '6px', 
                                            background: '#2563eb', 
                                            color: '#ffffff', 
                                            border: 'none', 
                                            borderRadius: '8px', 
                                            padding: '8px 14px', 
                                            fontSize: '0.84rem', 
                                            fontWeight: 700, 
                                            cursor: 'pointer',
                                            boxShadow: '0 2px 6px rgba(37,99,235,0.25)',
                                            transition: 'all 0.15s'
                                        }}
                                        onMouseEnter={e => e.currentTarget.style.background = '#1d4ed8'}
                                        onMouseLeave={e => e.currentTarget.style.background = '#2563eb'}
                                    >
                                        <Plus size={15} /> Add Product / Item
                                    </button>

                                    {/* Section */}
                                    <button 
                                        type="button"
                                        className="add-btn" 
                                        onClick={() => addLineItem('section')}
                                        style={{ 
                                            display: 'inline-flex', 
                                            alignItems: 'center', 
                                            gap: '5px', 
                                            background: '#f8fafc', 
                                            color: '#334155', 
                                            border: '1px solid #cbd5e1', 
                                            borderRadius: '8px', 
                                            padding: '8px 12px', 
                                            fontSize: '0.82rem', 
                                            fontWeight: 600, 
                                            cursor: 'pointer',
                                            transition: 'all 0.15s'
                                        }}
                                        onMouseEnter={e => { e.currentTarget.style.background = '#f1f5f9'; e.currentTarget.style.borderColor = '#94a3b8'; }}
                                        onMouseLeave={e => { e.currentTarget.style.background = '#f8fafc'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                                    >
                                        <List size={14} color="#64748b" /> Add Section
                                    </button>

                                    {/* Note */}
                                    <button 
                                        type="button"
                                        className="add-btn" 
                                        onClick={() => addLineItem('note')}
                                        style={{ 
                                            display: 'inline-flex', 
                                            alignItems: 'center', 
                                            gap: '5px', 
                                            background: '#f8fafc', 
                                            color: '#334155', 
                                            border: '1px solid #cbd5e1', 
                                            borderRadius: '8px', 
                                            padding: '8px 12px', 
                                            fontSize: '0.82rem', 
                                            fontWeight: 600, 
                                            cursor: 'pointer',
                                            transition: 'all 0.15s'
                                        }}
                                        onMouseEnter={e => { e.currentTarget.style.background = '#f1f5f9'; e.currentTarget.style.borderColor = '#94a3b8'; }}
                                        onMouseLeave={e => { e.currentTarget.style.background = '#f8fafc'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                                    >
                                        <FileText size={14} color="#64748b" /> Add Note
                                    </button>

                                    {/* From Catalog */}
                                    <div style={{ position: 'relative', display: 'inline-flex' }}>
                                        <div style={{ display: 'flex', alignItems: 'center' }}>
                                            <button 
                                                type="button"
                                                className="add-btn catalog-btn" 
                                                onClick={() => setShowCatalogDropdown(!showCatalogDropdown)}
                                                style={{ 
                                                    display: 'inline-flex', 
                                                    alignItems: 'center', 
                                                    gap: '6px', 
                                                    background: '#eff6ff', 
                                                    color: '#1d4ed8', 
                                                    border: '1px solid #bfdbfe', 
                                                    borderRadius: '8px 0 0 8px', 
                                                    padding: '8px 12px', 
                                                    fontSize: '0.82rem', 
                                                    fontWeight: 700, 
                                                    cursor: 'pointer' 
                                                }}
                                            >
                                                <Package size={14} color="#2563eb" /> From Catalog
                                            </button>
                                            <button
                                                type="button"
                                                className="add-btn"
                                                onClick={() => navigate('/catalog/new')}
                                                title="Add new item to catalog"
                                                style={{ 
                                                    background: '#eff6ff', 
                                                    color: '#1d4ed8', 
                                                    border: '1px solid #bfdbfe', 
                                                    borderLeft: 'none', 
                                                    borderRadius: '0 8px 8px 0', 
                                                    padding: '8px 8px', 
                                                    fontSize: '0.82rem', 
                                                    cursor: 'pointer' 
                                                }}
                                            >
                                                <Plus size={14} />
                                            </button>
                                        </div>
                                        {showCatalogDropdown && (
                                            <div style={{
                                                position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 50,
                                                minWidth: '380px', maxHeight: '380px',
                                                background: '#fff', border: '1px solid #e2e8f0',
                                                borderRadius: '12px', boxShadow: '0 12px 40px rgba(0,0,0,0.15)',
                                                overflow: 'hidden', display: 'flex', flexDirection: 'column'
                                            }}>
                                                {/* Header with search and close */}
                                                <div style={{
                                                    padding: '10px 12px', borderBottom: '1px solid #e2e8f0',
                                                    display: 'flex', alignItems: 'center', gap: '8px',
                                                    background: '#f8fafc'
                                                }}>
                                                    <input
                                                        type="text"
                                                        placeholder="Search catalog items..."
                                                        value={catalogSearch}
                                                        onChange={(e) => setCatalogSearch(e.target.value)}
                                                        autoFocus
                                                        style={{
                                                            flex: 1, padding: '8px 12px', border: '1px solid #e2e8f0',
                                                            borderRadius: '8px', fontSize: '0.85rem', outline: 'none',
                                                            background: '#fff'
                                                        }}
                                                    />
                                                    <button
                                                        onClick={() => { setShowCatalogDropdown(false); setCatalogSearch(''); }}
                                                        style={{
                                                            background: '#f1f5f9', border: 'none', borderRadius: '50%',
                                                            width: '30px', height: '30px', display: 'flex',
                                                            alignItems: 'center', justifyContent: 'center',
                                                            cursor: 'pointer', color: '#64748b', flexShrink: 0
                                                        }}
                                                        title="Close"
                                                    >
                                                        <X size={14} />
                                                    </button>
                                                </div>
                                                {/* Items list */}
                                                <div style={{ overflowY: 'auto', flex: 1 }}>
                                                    {catalog
                                                        .filter(cat =>
                                                            cat.name?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                                                            cat.specification?.toLowerCase().includes(catalogSearch.toLowerCase())
                                                        )
                                                        .map(cat => (
                                                            <button
                                                                key={cat.id}
                                                                onClick={() => { handleAddItemFromCatalog(cat); setCatalogSearch(''); setShowCatalogDropdown(false); }}
                                                                style={{
                                                                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
                                                                    gap: '2px', padding: '10px 14px', width: '100%', textAlign: 'left',
                                                                    background: 'none', border: 'none', borderBottom: '1px solid #f1f5f9',
                                                                    cursor: 'pointer', transition: 'background 0.15s'
                                                                }}
                                                                onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                                                                onMouseLeave={e => e.currentTarget.style.background = 'none'}
                                                            >
                                                                <span style={{ fontWeight: 600, color: '#1e293b', fontSize: '0.9rem' }}>{cat.name}</span>
                                                                {cat.specification && (
                                                                    <span style={{ fontSize: '0.75rem', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '340px' }}>
                                                                        {cat.specification}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))
                                                    }
                                                    {catalog.filter(cat =>
                                                        cat.name?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                                                        cat.specification?.toLowerCase().includes(catalogSearch.toLowerCase())
                                                    ).length === 0 && (
                                                            <div style={{ padding: '20px', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                                                                No items found
                                                            </div>
                                                        )}
                                                </div>
                                                {/* Footer */}
                                                <button
                                                    onClick={() => { setShowCatalogDropdown(false); navigate('/catalog'); }}
                                                    style={{
                                                        color: 'var(--accent)', fontWeight: 600, borderTop: '1px solid #e2e8f0',
                                                        padding: '10px 14px', background: '#fff', border: 'none',
                                                        cursor: 'pointer', textAlign: 'left', fontSize: '0.85rem'
                                                    }}
                                                    onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
                                                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                                                >
                                                    View All Catalog (Manage CRUD)
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {/* AI Extract */}
                                    <button 
                                        type="button"
                                        className="add-btn" 
                                        onClick={() => setShowDocumentParserModal(true)} 
                                        style={{ 
                                            display: 'inline-flex', 
                                            alignItems: 'center', 
                                            gap: '5px', 
                                            background: '#faf5ff', 
                                            color: '#7c3aed', 
                                            border: '1px solid #e9d5ff', 
                                            borderRadius: '8px', 
                                            padding: '8px 12px', 
                                            fontSize: '0.82rem', 
                                            fontWeight: 700, 
                                            cursor: 'pointer',
                                            transition: 'all 0.15s'
                                        }}
                                        onMouseEnter={e => { e.currentTarget.style.background = '#f3e8ff'; }}
                                        onMouseLeave={e => { e.currentTarget.style.background = '#faf5ff'; }}
                                    >
                                        <Sparkles size={14} color="#7c3aed" /> Image to Items
                                    </button>

                                    {/* Quick Attach */}
                                    <input 
                                        type="file" 
                                        id="quick-image-attach" 
                                        accept="image/*,application/pdf" 
                                        style={{ display: 'none' }} 
                                        onChange={handleQuickImageAttach} 
                                    />
                                    <button 
                                        type="button"
                                        className="add-btn" 
                                        onClick={() => document.getElementById('quick-image-attach').click()} 
                                        style={{ 
                                            display: 'inline-flex', 
                                            alignItems: 'center', 
                                            gap: '5px', 
                                            background: '#f0fdf4', 
                                            color: '#16a34a', 
                                            border: '1px solid #bbf7d0', 
                                            borderRadius: '8px', 
                                            padding: '8px 12px', 
                                            fontSize: '0.82rem', 
                                            fontWeight: 700, 
                                            cursor: 'pointer',
                                            transition: 'all 0.15s'
                                        }}
                                        disabled={saving}
                                        onMouseEnter={e => { e.currentTarget.style.background = '#dcfce7'; }}
                                        onMouseLeave={e => { e.currentTarget.style.background = '#f0fdf4'; }}
                                    >
                                        {saving ? <Loader2 size={14} className="animate-spin" /> : <Paperclip size={14} />} 
                                        {saving ? 'Uploading...' : 'Quick Attach'}
                                    </button>
                                </div>
                            </div>

                            {/* Right Side: Redesigned Summary Box (50% Column) */}
                            {formData.document_type !== 'Enquiry' && (
                                <div className="summary-box" style={{ 
                                    width: '100%', 
                                    background: '#ffffff', 
                                    borderRadius: '16px', 
                                    border: '1px solid #cbd5e1', 
                                    boxShadow: '0 4px 20px rgba(0,0,0,0.04)', 
                                    overflow: 'hidden', 
                                    padding: 0 
                                }}>
                                    {/* Advance Deposit & Billing Split Automation Tool */}
                                    <div style={{
                                        background: '#f8fafc',
                                        borderBottom: '1px solid #e2e8f0',
                                        padding: '14px 16px'
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '0.78rem', color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                                <Percent size={14} color="#2563eb" />
                                                <span>Advance Billing % Split</span>
                                            </div>
                                            {lineItems.some(i => i.full_unit_price !== undefined && i.full_unit_price !== i.unit_price) && (
                                                <button
                                                    type="button"
                                                    onClick={restoreFullPrices}
                                                    style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', padding: '3px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
                                                >
                                                    ↺ Reset 100%
                                                </button>
                                            )}
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '4px' }}>
                                            {[15, 20, 30, 50, 70, 100].map(pct => (
                                                <button
                                                    key={pct}
                                                    type="button"
                                                    onClick={() => pct === 100 ? restoreFullPrices() : applyBillingPercentageSplit(pct)}
                                                    style={{
                                                        background: '#ffffff',
                                                        color: '#334155',
                                                        border: '1px solid #cbd5e1',
                                                        padding: '5px 2px',
                                                        borderRadius: '6px',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        textAlign: 'center',
                                                        cursor: 'pointer',
                                                        transition: 'all 0.15s'
                                                    }}
                                                    onMouseEnter={e => { e.currentTarget.style.background = '#eff6ff'; e.currentTarget.style.borderColor = '#3b82f6'; e.currentTarget.style.color = '#1d4ed8'; }}
                                                    onMouseLeave={e => { e.currentTarget.style.background = '#ffffff'; e.currentTarget.style.borderColor = '#cbd5e1'; e.currentTarget.style.color = '#334155'; }}
                                                >
                                                    {pct === 100 ? 'Full' : `${pct}%`}
                                                </button>
                                            ))}
                                        </div>

                                        {/* Custom % Input Box */}
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '10px' }}>
                                            <div style={{ position: 'relative', flex: 1 }}>
                                                <input 
                                                    type="number" 
                                                    placeholder="Custom % (e.g. 15)" 
                                                    value={customBillingPercent}
                                                    onChange={(e) => setCustomBillingPercent(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter' && customBillingPercent) {
                                                            e.preventDefault();
                                                            applyBillingPercentageSplit(customBillingPercent);
                                                        }
                                                    }}
                                                    style={{
                                                        width: '100%',
                                                        padding: '5px 24px 5px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid #cbd5e1',
                                                        fontSize: '0.76rem',
                                                        fontWeight: 600,
                                                        background: '#fff',
                                                        outline: 'none',
                                                        boxSizing: 'border-box'
                                                    }}
                                                />
                                                <span style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', fontSize: '0.75rem', fontWeight: 800, color: '#94a3b8' }}>%</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (customBillingPercent) applyBillingPercentageSplit(customBillingPercent);
                                                }}
                                                disabled={!customBillingPercent}
                                                style={{
                                                    background: '#2563eb',
                                                    color: '#fff',
                                                    border: 'none',
                                                    padding: '5px 12px',
                                                    borderRadius: '6px',
                                                    fontSize: '0.74rem',
                                                    fontWeight: 700,
                                                    cursor: customBillingPercent ? 'pointer' : 'not-allowed',
                                                    opacity: customBillingPercent ? 1 : 0.5,
                                                    whiteSpace: 'nowrap'
                                                }}
                                            >
                                                Apply
                                            </button>
                                        </div>
                                    </div>

                                    {/* Financial Breakdown */}
                                    <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.86rem', color: '#64748b' }}>
                                            <span>Untaxed Amount:</span>
                                            <span style={{ fontWeight: 700, color: '#1e293b' }}>{formData.currency} {(formData.subtotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                        </div>

                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.86rem', color: '#64748b' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <span>Discount:</span>
                                                <div style={{ display: 'flex', alignItems: 'center', background: '#f8fafc', borderRadius: '6px', padding: '2px 4px', border: '1px solid #e2e8f0' }}>
                                                    <input 
                                                        type="number" 
                                                        className="table-input" 
                                                        style={{ width: discountType === 'percent' ? '42px' : '65px', padding: '1px 3px', border: 'none', background: 'transparent', textAlign: 'right', fontWeight: 700, fontSize: '0.8rem' }}
                                                        value={discountType === 'percent' ? formData.discount_percent : (discountType === 'lumpsum' ? formData.discount_amount : 0)}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            if (discountType === 'percent') {
                                                                setFormData(prev => ({ ...prev, discount_percent: val, discount_amount: 0 }));
                                                            } else {
                                                                setFormData(prev => ({ ...prev, discount_amount: val, discount_percent: 0 }));
                                                            }
                                                        }}
                                                        placeholder="0"
                                                    />
                                                    <select 
                                                        value={discountType}
                                                        onChange={(e) => {
                                                            const newType = e.target.value;
                                                            setDiscountType(newType);
                                                            setFormData(prev => ({ ...prev, discount_percent: 0, discount_amount: 0 }));
                                                        }}
                                                        style={{ border: 'none', background: 'transparent', fontSize: '0.72rem', fontWeight: 800, color: '#475569', cursor: 'pointer', outline: 'none' }}
                                                    >
                                                        <option value="percent">%</option>
                                                        <option value="lumpsum">{formData.currency}</option>
                                                    </select>
                                                </div>
                                            </div>
                                            <span style={{ fontWeight: 700, color: (formData.discount_amount > 0) ? '#dc2626' : '#94a3b8' }}>- {formData.currency} {(formData.discount_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>

                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.86rem', color: '#64748b' }}>
                                            <span>Taxes:</span>
                                            <span style={{ fontWeight: 700, color: '#1e293b' }}>{formData.currency} {formData.tax_amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                        </div>

                                        <div style={{ height: '1px', background: '#e2e8f0', margin: '2px 0' }} />

                                        {/* Total Box */}
                                        <div style={{ 
                                            background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)', 
                                            borderRadius: '10px', 
                                            padding: '12px 16px', 
                                            color: '#ffffff', 
                                            display: 'flex', 
                                            justifyContent: 'space-between', 
                                            alignItems: 'center',
                                            boxShadow: '0 3px 10px rgba(30, 58, 138, 0.18)'
                                        }}>
                                            <div>
                                                <span style={{ fontSize: '0.88rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#bfdbfe' }}>Total:</span>
                                                {isZeroTotal && (
                                                    <div style={{ fontSize: '0.68rem', color: '#93c5fd', fontWeight: 700, marginTop: '2px', letterSpacing: '0.03em' }}>
                                                        CUSTOMER PICKS SERVICES
                                                    </div>
                                                )}
                                            </div>
                                            <div style={{ textAlign: 'right' }}>
                                                <span style={{ fontSize: '1.35rem', fontWeight: 900, color: '#ffffff', letterSpacing: '-0.02em' }}>
                                                    {formData.currency} {isZeroTotal ? '0.00' : (formData.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                </span>
                                                {isZeroTotal && (
                                                    <div style={{ fontSize: '0.72rem', color: '#bfdbfe', fontWeight: 600, marginTop: '1px' }}>
                                                        (Calculated: {formData.currency} {(formData.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })})
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Zero Total / Customer to Pick Services Toggle */}
                                        {formData.document_type === 'Quotation' && (
                                            <div 
                                                onClick={() => handleToggleZeroTotal(!isZeroTotal)}
                                                style={{
                                                    marginTop: '6px',
                                                    padding: '10px 12px',
                                                    background: isZeroTotal ? '#eff6ff' : '#f8fafc',
                                                    border: isZeroTotal ? '1.5px solid #3b82f6' : '1px solid #e2e8f0',
                                                    borderRadius: '10px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '10px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <input 
                                                        type="checkbox"
                                                        id="zero-total-checkbox"
                                                        checked={isZeroTotal}
                                                        onChange={(e) => handleToggleZeroTotal(e.target.checked)}
                                                        onClick={(e) => e.stopPropagation()}
                                                        style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#2563eb' }}
                                                    />
                                                    <label htmlFor="zero-total-checkbox" style={{ cursor: 'pointer', margin: 0 }}>
                                                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: isZeroTotal ? '#1d4ed8' : '#334155' }}>
                                                            Customer to Pick Services
                                                        </div>
                                                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                                                            Shows Total as 0.00 in Print & Email
                                                        </div>
                                                    </label>
                                                </div>
                                                {isZeroTotal && (
                                                    <span style={{ fontSize: '0.68rem', fontWeight: 800, background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '12px', whiteSpace: 'nowrap' }}>
                                                        Total: 0.00
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                        
                        {/* Terms & Conditions + Notes & Comments (50% + 50% 2-Column Grid) */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px', marginTop: '24px' }}>
                            {/* Terms & Conditions */}
                            <div className="glass-panel" style={{ margin: 0, padding: '16px', border: '1px solid #cbd5e1', borderRadius: '16px', background: '#f8fafc', display: 'flex', flexDirection: 'column' }}>
                                <div className="form-item" style={{ margin: 0, display: 'flex', flexDirection: 'column', flex: 1 }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                                        <div style={{ width: '36px', height: '36px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>
                                            <FileText size={18} color="#2563eb" />
                                        </div>
                                        <span style={{ fontWeight: 800, fontSize: '1.05rem', color: '#1e3a8a', letterSpacing: '-0.01em' }}>Terms & Conditions</span>
                                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
                                            <select 
                                                className="form-select-sm"
                                                onChange={(e) => {
                                                    if (e.target.value) {
                                                        handleEditorChange('terms_conditions', TC_PRESETS[e.target.value]);
                                                    }
                                                }}
                                                style={{ fontSize: '0.75rem', padding: '4px 8px', borderRadius: '8px' }}
                                            >
                                                <option value="">Load Preset...</option>
                                                <option value="Enquiry">Enquiry Terms</option>
                                                <option value="Quotation">Quotation Terms</option>
                                                <option value="Purchase Order">P.O. Terms</option>
                                            </select>
                                        </div>
                                    </label>
                                    <div style={{ background: '#fff', borderRadius: '12px', padding: '8px', border: '1px solid #e2e8f0', flex: 1, display: 'flex', flexDirection: 'column' }}>
                                        <RichTextEditor
                                            value={formData.terms_conditions}
                                            onChange={(val) => handleEditorChange('terms_conditions', val)}
                                            placeholder="Payment terms, delivery details..."
                                            height="180px"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Notes & Comments */}
                            <div className="glass-panel" style={{ margin: 0, padding: '16px', border: '1px solid #cbd5e1', borderRadius: '16px', background: '#f8fafc', display: 'flex', flexDirection: 'column' }}>
                                <div className="form-item" style={{ margin: 0, display: 'flex', flexDirection: 'column', flex: 1 }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                                        <div style={{ width: '36px', height: '36px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 4px rgba(0,0,0,0.05)' }}>
                                            <FileText size={18} color="#2563eb" />
                                        </div>
                                        <span style={{ fontWeight: 800, fontSize: '1.05rem', color: '#1e3a8a', letterSpacing: '-0.01em' }}>Notes & Comments</span>
                                        
                                        <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
                                            <select 
                                                className="form-select-sm"
                                                onChange={(e) => {
                                                    if (e.target.value) {
                                                        const currentVal = formData.notes || '';
                                                        const templateVal = NOTES_PRESETS[e.target.value];
                                                        handleEditorChange('notes', currentVal + (currentVal ? '<br/><br/>' : '') + templateVal);
                                                        e.target.value = ''; // Reset select
                                                    }
                                                }}
                                                style={{ fontSize: '0.75rem', padding: '4px 8px', borderRadius: '8px' }}
                                                defaultValue=""
                                            >
                                                <option value="" disabled>Load Standard Note...</option>
                                                <option value="General">General Note</option>
                                                <option value="Delivery">Delivery Details</option>
                                                <option value="Payment">Payment Info</option>
                                            </select>
                                        </div>
                                    </label>
                                    <div style={{ background: '#fff', borderRadius: '12px', padding: '8px', border: '1px solid #e2e8f0', flex: 1, display: 'flex', flexDirection: 'column' }}>
                                        <RichTextEditor
                                            value={formData.notes}
                                            onChange={(val) => handleEditorChange('notes', val)}
                                            placeholder="Add additional notes, technical details, or comments for this document (Included in PDF)..."
                                            height="180px"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                    {/* ═══════════════ JOB DOCUMENT SUITE PANEL ═══════════════ */}
                    {(() => {
                        const jobNo = formData.assigned_job_no || (formData.document_type === 'Job' ? formData.document_no : '');
                        if (!jobNo) return null;
                        return (
                            <div className="glass-panel" style={{ marginTop: '28px', borderRadius: '20px', border: '1.5px solid #e2e8f0', background: '#fff', overflow: 'hidden', boxShadow: '0 4px 24px rgba(0,0,0,0.04)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 24px', background: 'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%)', borderBottom: '1px solid #e2e8f0' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                            <FileCheck size={18} color="#fff" />
                                        </div>
                                        <div>
                                            <div style={{ fontSize: '1rem', fontWeight: 800, color: '#1e293b' }}>
                                                Job Document Suite
                                                {!loadingSuiteDocs && suiteDocs.length > 0 && (
                                                    <span style={{ marginLeft: '10px', background: '#6366f1', color: '#fff', borderRadius: '20px', padding: '2px 10px', fontSize: '0.72rem', fontWeight: 700, verticalAlign: 'middle' }}>
                                                        {suiteDocs.length} doc{suiteDocs.length !== 1 ? 's' : ''}
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                                                All documents linked to job <strong style={{ color: '#4f46e5' }}>{jobNo}</strong>
                                            </div>
                                        </div>
                                    </div>
                                    <div style={{ position: 'relative' }}>
                                        <button onClick={() => setShowCreateDocMenu(prev => !prev)} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', border: 'none', borderRadius: '10px', padding: '8px 16px', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 8px rgba(99,102,241,0.3)' }}>
                                            <Plus size={16} /> Create Document <ChevronDown size={14} />
                                        </button>
                                        {showCreateDocMenu && (
                                            <>
                                                <div style={{ position: 'fixed', inset: 0, zIndex: 90 }} onClick={() => setShowCreateDocMenu(false)} />
                                                <div style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: '14px', boxShadow: '0 12px 32px rgba(0,0,0,0.12)', zIndex: 100, minWidth: '220px', padding: '6px' }}>
                                                    {SUITE_DOC_TYPES.map(docType => {
                                                        const clr = SUITE_DOC_COLORS[docType] || { bg: '#f8fafc', color: '#475569', border: '#e2e8f0' };
                                                        const urlSlug = docType.toLowerCase().replace(/\s+/g, '-');
                                                        return (
                                                            <button 
                                                                key={docType} 
                                                                onClick={() => { 
                                                                    setShowCreateDocMenu(false); 
                                                                    if (docType === 'Credit Note') {
                                                                        const invoiceDocs = suiteDocs.filter(d => d.document_type === 'Tax Invoice');
                                                                        if (invoiceDocs.length === 0) {
                                                                            toast.error('A Tax Invoice must be created first before issuing a Credit Note.');
                                                                            return;
                                                                        }
                                                                        if (invoiceDocs.length === 1) {
                                                                            navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jobNo)}&source_id=${invoiceDocs[0].id}`);
                                                                            return;
                                                                        }
                                                                        setCreditNotePickerModal({ isOpen: true, invoices: invoiceDocs, jobNo: jobNo });
                                                                        return;
                                                                    }
                                                                    navigate(`/workflows/editor/${urlSlug}/new?assigned_job_no=${encodeURIComponent(jobNo)}&source_id=${id || ''}`); 
                                                                }} 
                                                                style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '9px 12px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', fontSize: '0.87rem', fontWeight: 600, color: '#334155' }} 
                                                                onMouseOver={e => e.currentTarget.style.background = clr.bg} 
                                                                onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                                            >
                                                                <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: clr.color, flexShrink: 0 }} />
                                                                {docType}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                                {loadingSuiteDocs ? (
                                    <div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}><Loader2 size={18} className="animate-spin" /> Loading suite documents…</div>
                                ) : suiteDocs.length === 0 ? (
                                    <div style={{ padding: '40px', textAlign: 'center' }}>
                                        <FileText size={36} color="#cbd5e1" style={{ margin: '0 auto 12px' }} />
                                        <div style={{ color: '#64748b', fontWeight: 600, fontSize: '0.9rem' }}>No documents created yet for this job</div>
                                        <div style={{ color: '#94a3b8', fontSize: '0.8rem', marginTop: '4px' }}>Use "Create Document" above to add Delivery Orders, Invoices, and more.</div>
                                    </div>
                                ) : (
                                    <div style={{ overflowX: 'auto', padding: '16px 20px' }}>
                                        {/* Duplicate Documents Warning & Cleanup Panel */}
                                        {(() => {
                                            const duplicateGroups = getDuplicateDocGroups(suiteDocs);
                                            const hasDuplicates = Object.keys(duplicateGroups).length > 0;
                                            if (!hasDuplicates) return null;
                                            return (
                                                <div style={{
                                                    background: '#fffbeb',
                                                    border: '1.5px solid #f59e0b',
                                                    borderRadius: '12px',
                                                    padding: '12px 18px',
                                                    marginBottom: '16px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    flexWrap: 'wrap',
                                                    gap: '12px',
                                                    boxShadow: '0 2px 8px rgba(245, 158, 11, 0.08)'
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                        <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', flexShrink: 0 }}>
                                                            <AlertTriangle size={18} />
                                                        </div>
                                                        <div>
                                                            <div style={{ fontWeight: 800, color: '#92400e', fontSize: '0.9rem' }}>
                                                                Duplicate Documents Detected in Job Suite
                                                            </div>
                                                            <div style={{ color: '#b45309', fontSize: '0.78rem', marginTop: '2px' }}>
                                                                {Object.entries(duplicateGroups).map(([type, list]) => `${list.length}x ${type}s`).join(', ')}. 
                                                                Keep the latest saved document and delete older duplicate(s) on your approval.
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDuplicateCleanupModal({ isOpen: true, groups: duplicateGroups })}
                                                        style={{
                                                            background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                                                            color: '#fff',
                                                            border: 'none',
                                                            borderRadius: '8px',
                                                            padding: '8px 16px',
                                                            fontSize: '0.8rem',
                                                            fontWeight: 700,
                                                            cursor: 'pointer',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '6px',
                                                            boxShadow: '0 2px 4px rgba(220, 38, 38, 0.25)'
                                                        }}
                                                    >
                                                        <Trash2 size={13} /> Clean Duplicates (Keep Latest)
                                                    </button>
                                                </div>
                                            );
                                        })()}

                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.87rem' }}>
                                            <thead>
                                                <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                                                    <th style={{ padding: '10px 16px', textAlign: 'left', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Type</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'left', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>#</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'left', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Document No.</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'left', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Date</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'right', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Amount</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'center', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status</th>
                                                    <th style={{ padding: '10px 16px', textAlign: 'right', fontWeight: 700, color: '#475569', fontSize: '0.73rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {linkedEnquiry && (
                                                    <tr style={{ borderBottom: '1px solid #f1f5f9', background: '#fffbeb' }}>
                                                        <td style={{ padding: '12px 16px' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '3px 10px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 700, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', whiteSpace: 'nowrap' }}><span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#b45309', flexShrink: 0 }} />Customer Enquiry</span></td>
                                                        <td style={{ padding: '12px 16px', fontWeight: 800, color: '#b45309', fontSize: '0.9rem' }}>#0</td>
                                                        <td style={{ padding: '12px 16px' }}>
                                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                                <span style={{ fontWeight: 700, color: '#1e293b' }}>{linkedEnquiry.enquiry_no}</span>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleCopyText(linkedEnquiry.enquiry_no, 'enquiry-' + linkedEnquiry.id, 'Enquiry No');
                                                                    }}
                                                                    title={`Copy ${linkedEnquiry.enquiry_no} to clipboard`}
                                                                    style={{
                                                                        background: copiedDocId === 'enquiry-' + linkedEnquiry.id ? '#dcfce7' : '#f1f5f9',
                                                                        border: copiedDocId === 'enquiry-' + linkedEnquiry.id ? '1px solid #86efac' : '1px solid #e2e8f0',
                                                                        color: copiedDocId === 'enquiry-' + linkedEnquiry.id ? '#15803d' : '#64748b',
                                                                        borderRadius: '5px',
                                                                        padding: '2px 5px',
                                                                        cursor: 'pointer',
                                                                        display: 'inline-flex',
                                                                        alignItems: 'center',
                                                                        justifyContent: 'center',
                                                                        transition: 'all 0.15s ease'
                                                                    }}
                                                                >
                                                                    {copiedDocId === 'enquiry-' + linkedEnquiry.id ? <CheckCircle2 size={12} color="#15803d" /> : <Copy size={12} />}
                                                                </button>
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{linkedEnquiry.issue_date ? new Date(linkedEnquiry.issue_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                                                        <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 600, color: '#94a3b8' }}>—</td>
                                                        <td style={{ padding: '12px 16px', textAlign: 'center' }}><span style={{ padding: '3px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700, background: '#fef3c7', color: '#b45309' }}>{linkedEnquiry.status || 'Active'}</span></td>
                                                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                                                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                                                                <button 
                                                                    type="button"
                                                                    onClick={() => window.open(`/workflows/enquiry/print/${linkedEnquiry.id}`, '_blank')}
                                                                    title={`View / Print PDF for Enquiry ${linkedEnquiry.enquiry_no} in new window`}
                                                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#4338ca', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,0.03)', transition: 'all 0.15s ease' }}
                                                                    onMouseOver={e => { e.currentTarget.style.background = '#eef2ff'; e.currentTarget.style.borderColor = '#c7d2fe'; }}
                                                                    onMouseOut={e => { e.currentTarget.style.background = '#ffffff'; e.currentTarget.style.borderColor = '#cbd5e1'; }}
                                                                >
                                                                    <Printer size={13} /> PDF
                                                                </button>
                                                                <button 
                                                                    onClick={() => navigate(`/workflows/enquiry/${linkedEnquiry.id}`)}
                                                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 12px', borderRadius: '7px', border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                                                                >
                                                                    <Eye size={13} /> Open
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                                {(() => {
                                                    const duplicateGroups = getDuplicateDocGroups(suiteDocs);
                                                    return suiteDocs.map((doc) => {
                                                        const clr = SUITE_DOC_COLORS[doc.document_type] || { bg: '#f8fafc', color: '#475569', border: '#e2e8f0' };
                                                        const seqLabel = getSuiteDocSequenceLabel(doc, suiteDocs);
                                                        const isCurrent = doc.id === id;
                                                        const urlSlug = doc.document_type.toLowerCase().replace(/\s+/g, '-');
                                                        const dupList = duplicateGroups[doc.document_type];
                                                        const isDup = dupList && dupList.length > 1;
                                                        const isNewestInGroup = isDup && dupList[0].id === doc.id;

                                                        return (
                                                            <tr key={doc.id} style={{ borderBottom: '1px solid #f1f5f9', background: isCurrent ? '#f0f9ff' : (isDup && !isNewestInGroup ? '#fff5f5' : 'transparent') }} onMouseOver={e => { if (!isCurrent) e.currentTarget.style.background = isDup && !isNewestInGroup ? '#fee2e2' : '#f8fafc'; }} onMouseOut={e => { if (!isCurrent) e.currentTarget.style.background = isDup && !isNewestInGroup ? '#fff5f5' : 'transparent'; }}>
                                                                <td style={{ padding: '12px 16px' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '3px 10px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 700, background: clr.bg, color: clr.color, border: `1px solid ${clr.border}`, whiteSpace: 'nowrap' }}><span style={{ width: '7px', height: '7px', borderRadius: '50%', background: clr.color, flexShrink: 0 }} />{doc.document_type}</span></td>
                                                                <td style={{ padding: '12px 16px', fontWeight: 800, color: clr.color, fontSize: '0.9rem' }}>{seqLabel}</td>
                                                                <td style={{ padding: '12px 16px' }}>
                                                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                        <span style={{ fontWeight: 700, color: '#1e293b' }}>{doc.document_no}</span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleCopyText(doc.document_no, doc.id, `${doc.document_type} No`);
                                                                            }}
                                                                            title={`Copy ${doc.document_no} to clipboard`}
                                                                            style={{
                                                                                background: copiedDocId === doc.id ? '#dcfce7' : '#f1f5f9',
                                                                                border: copiedDocId === doc.id ? '1px solid #86efac' : '1px solid #e2e8f0',
                                                                                color: copiedDocId === doc.id ? '#15803d' : '#64748b',
                                                                                borderRadius: '5px',
                                                                                padding: '2px 5px',
                                                                                cursor: 'pointer',
                                                                                display: 'inline-flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                transition: 'all 0.15s ease'
                                                                            }}
                                                                        >
                                                                            {copiedDocId === doc.id ? <CheckCircle2 size={12} color="#15803d" /> : <Copy size={12} />}
                                                                        </button>
                                                                        {isCurrent && <span style={{ marginLeft: '4px', background: '#dbeafe', color: '#1d4ed8', borderRadius: '6px', padding: '1px 7px', fontSize: '0.7rem', fontWeight: 700 }}>Current</span>}
                                                                        {isDup && isNewestInGroup && <span style={{ marginLeft: '4px', background: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0', borderRadius: '4px', padding: '1px 6px', fontSize: '0.68rem', fontWeight: 700 }} title="This is the latest updated version of this document">Latest</span>}
                                                                        {isDup && !isNewestInGroup && <span style={{ marginLeft: '4px', background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '4px', padding: '1px 6px', fontSize: '0.68rem', fontWeight: 700 }} title="Older duplicate version. Can be safely deleted to keep only latest">Older Duplicate</span>}
                                                                    </div>
                                                                </td>
                                                                <td style={{ padding: '12px 16px', color: '#64748b' }}>{doc.issue_date ? new Date(doc.issue_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                                                                <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 600, color: '#1e293b' }}>{doc.total_amount != null && doc.total_amount > 0 ? `${doc.currency || 'SGD'} ${Number(doc.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : <span style={{ color: '#94a3b8' }}>—</span>}</td>
                                                                <td style={{ padding: '12px 16px', textAlign: 'center' }}><span style={{ padding: '3px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 700, background: doc.status === 'Draft' ? '#f1f5f9' : doc.status === 'Paid' ? '#dcfce7' : doc.status === 'Cancelled' ? '#fee2e2' : '#eff6ff', color: doc.status === 'Draft' ? '#64748b' : doc.status === 'Paid' ? '#15803d' : doc.status === 'Cancelled' ? '#b91c1c' : '#1d4ed8' }}>{doc.status || 'Draft'}</span></td>
                                                                <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                                                                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                                                                        {(doc.document_type === 'Delivery Order' || doc.document_type === 'Packing List') && (
                                                                            <button 
                                                                                onClick={() => {
                                                                                    const fullDoc = { 
                                                                                        ...doc, 
                                                                                        items: doc.items || lineItems,
                                                                                        partners: doc.partners || partners.find(p => p.id === doc.partner_id),
                                                                                        contacts: doc.contacts || contacts.find(c => c.id === doc.contact_id),
                                                                                        vessels: doc.vessels || vessels.find(v => v.id === doc.vessel_id),
                                                                                        work_locations: doc.work_locations || workLocations.find(w => w.id === doc.work_location_id)
                                                                                    };
                                                                                    setDoLabelModal({ isOpen: true, doc: fullDoc });
                                                                                }}
                                                                                title="Print DO Shipping Label Sticker" 
                                                                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 9px', borderRadius: '7px', border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 600 }}
                                                                            >
                                                                                <Truck size={13} /> Label
                                                                            </button>
                                                                        )}
                                                                        <button 
                                                                            type="button"
                                                                            onClick={() => window.open(`/workflows/print/${doc.id}`, '_blank')}
                                                                            title={`View / Print PDF for ${doc.document_no} in new window`}
                                                                            style={{ 
                                                                                display: 'inline-flex', 
                                                                                alignItems: 'center', 
                                                                                gap: '4px', 
                                                                                padding: '5px 10px', 
                                                                                borderRadius: '7px', 
                                                                                border: '1px solid #cbd5e1', 
                                                                                background: '#ffffff', 
                                                                                color: '#4338ca', 
                                                                                fontSize: '0.78rem', 
                                                                                fontWeight: 700, 
                                                                                cursor: 'pointer',
                                                                                boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                                                                transition: 'all 0.15s ease'
                                                                            }}
                                                                            onMouseOver={e => { 
                                                                                e.currentTarget.style.background = '#eef2ff'; 
                                                                                e.currentTarget.style.borderColor = '#c7d2fe'; 
                                                                            }}
                                                                            onMouseOut={e => { 
                                                                                e.currentTarget.style.background = '#ffffff'; 
                                                                                e.currentTarget.style.borderColor = '#cbd5e1'; 
                                                                            }}
                                                                        >
                                                                            <Printer size={13} /> PDF
                                                                        </button>
                                                                        <button 
                                                                            type="button"
                                                                            onClick={() => handleDuplicateSuiteDoc(doc)}
                                                                            disabled={duplicatingSuiteDocId === doc.id}
                                                                            title={`Duplicate / Copy ${doc.document_type} ${doc.document_no}`}
                                                                            style={{ 
                                                                                display: 'inline-flex', 
                                                                                alignItems: 'center', 
                                                                                gap: '4px', 
                                                                                padding: '5px 10px', 
                                                                                borderRadius: '7px', 
                                                                                border: '1px solid #c7d2fe', 
                                                                                background: '#eef2ff', 
                                                                                color: '#4338ca', 
                                                                                fontSize: '0.78rem', 
                                                                                fontWeight: 700, 
                                                                                cursor: duplicatingSuiteDocId === doc.id ? 'not-allowed' : 'pointer',
                                                                                boxShadow: '0 1px 2px rgba(67, 56, 202, 0.05)',
                                                                                transition: 'all 0.15s ease'
                                                                            }}
                                                                            onMouseOver={e => { 
                                                                                if (duplicatingSuiteDocId !== doc.id) {
                                                                                    e.currentTarget.style.background = '#e0e7ff'; 
                                                                                    e.currentTarget.style.borderColor = '#a5b4fc'; 
                                                                                }
                                                                            }}
                                                                            onMouseOut={e => { 
                                                                                if (duplicatingSuiteDocId !== doc.id) {
                                                                                    e.currentTarget.style.background = '#eef2ff'; 
                                                                                    e.currentTarget.style.borderColor = '#c7d2fe'; 
                                                                                }
                                                                            }}
                                                                        >
                                                                            {duplicatingSuiteDocId === doc.id ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />} Copy
                                                                        </button>
                                                                        {!isCurrent ? (<button onClick={() => navigate(`/workflows/editor/${urlSlug}/${doc.id}`)} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 12px', borderRadius: '7px', border: '1px solid #e2e8f0', background: '#f8fafc', color: '#475569', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }} onMouseOver={e => { e.currentTarget.style.background = clr.bg; e.currentTarget.style.color = clr.color; e.currentTarget.style.borderColor = clr.border; }} onMouseOut={e => { e.currentTarget.style.background = '#f8fafc'; e.currentTarget.style.color = '#475569'; e.currentTarget.style.borderColor = '#e2e8f0'; }}><Eye size={13} /> Open</button>) : (<span style={{ fontSize: '0.75rem', color: '#94a3b8', fontStyle: 'italic', padding: '5px 8px' }}>Viewing</span>)}
                                                                        <button 
                                                                            onClick={() => handleDeleteSuiteDoc(doc)} 
                                                                            title={isDup && !isNewestInGroup ? `Delete older duplicate copy ${doc.document_no}` : `Delete ${doc.document_type} ${doc.document_no}`} 
                                                                            style={{ 
                                                                                display: 'inline-flex', 
                                                                                alignItems: 'center', 
                                                                                gap: '4px',
                                                                                padding: '5px 8px', 
                                                                                borderRadius: '7px', 
                                                                                border: '1px solid #fecaca', 
                                                                                background: isDup && !isNewestInGroup ? '#ef4444' : '#fef2f2', 
                                                                                color: isDup && !isNewestInGroup ? '#ffffff' : '#b91c1c', 
                                                                                fontSize: '0.78rem', 
                                                                                cursor: 'pointer',
                                                                                fontWeight: isDup && !isNewestInGroup ? 700 : 500
                                                                            }} 
                                                                            onMouseOver={e => e.currentTarget.style.background = isDup && !isNewestInGroup ? '#dc2626' : '#fee2e2'} 
                                                                            onMouseOut={e => e.currentTarget.style.background = isDup && !isNewestInGroup ? '#ef4444' : '#fef2f2'}
                                                                        >
                                                                            <Trash2 size={13} />
                                                                            {isDup && !isNewestInGroup && <span>Delete</span>}
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        );
                                                    });
                                                })()}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                        {/* ═══════════════ EMBEDDED VERTICAL STACK SECTIONS ═══════════════ */}
                        {/* 2. Payments & GST */}
                        <div id="section-payments" style={{ marginTop: '12px' }}>
                            <div className="glass-panel job-payments">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#1e293b' }}>Payments & GST Dashboard</h2>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#64748b' }}>Reporting Period:</label>
                                <select 
                                    className="form-select" 
                                    value={paymentQuarter} 
                                    onChange={(e) => setPaymentQuarter(e.target.value)}
                                    style={{ width: '150px', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}
                                >
                                    <option value="All">Full Project</option>
                                    <option value="Q1">Q1 (Jan - Mar)</option>
                                    <option value="Q2">Q2 (Apr - Jun)</option>
                                    <option value="Q3">Q3 (Jul - Sep)</option>
                                    <option value="Q4">Q4 (Oct - Dec)</option>
                                </select>
                            </div>
                        </div>

                        {/* GST & Financial Summary */}
                        {(() => {
                            const getQuarter = (dateStr) => {
                                if (!dateStr) return 'Q1';
                                const month = new Date(dateStr).getMonth();
                                if (isNaN(month)) return 'Q1';
                                if (month <= 2) return 'Q1';
                                if (month <= 5) return 'Q2';
                                if (month <= 8) return 'Q3';
                                return 'Q4';
                            };

                            const fCust = paymentQuarter === 'All' ? customerPayments : customerPayments.filter(p => getQuarter(p.payment_date) === paymentQuarter);
                            const fSupp = paymentQuarter === 'All' ? expenses : expenses.filter(p => getQuarter(p.invoice_date) === paymentQuarter);
                            
                            const fInvoices = workflowDocs.filter(d => 
                                (d.document_type === 'Tax Invoice' || d.document_type === 'Proforma Invoice') &&
                                (paymentQuarter === 'All' || getQuarter(d.issue_date) === paymentQuarter)
                            );

                            const ledgerItems = [
                                ...fInvoices.map(inv => ({
                                    ...inv,
                                    isSuiteInvoice: true,
                                    invoice_no: inv.document_no,
                                    payment_date: inv.issue_date,
                                    gst_amount: inv.tax_amount || 0,
                                    amount: inv.total_amount || 0,
                                    proof_url: inv.attachment_urls?.[0] || null
                                })),
                                ...fCust.map(p => ({
                                    ...p,
                                    isSuiteInvoice: false,
                                    invoice_no: p.invoice_no,
                                    payment_date: p.payment_date,
                                    gst_amount: p.gst_amount || 0,
                                    amount: p.amount || 0,
                                    proof_url: p.proof_url
                                }))
                            ].sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

                            const outGst = fInvoices.length > 0 
                                ? fInvoices.reduce((acc, inv) => acc + (parseFloat(inv.tax_amount) || 0), 0)
                                : fCust.reduce((acc, p) => acc + (parseFloat(p.gst_amount) || 0), 0);
                                
                            const inGst = fSupp.reduce((acc, p) => acc + (parseFloat(p.gst_amount) || 0), 0);
                            const netGst = outGst - inGst;

                            return (
                                <>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginBottom: '32px' }}>
                                    <div className="summary-card" style={{ background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)', padding: '20px', borderRadius: '16px', border: '1px solid #bfdbfe' }}>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#1e40af', textTransform: 'uppercase', marginBottom: '8px' }}>Output GST (Collected)</div>
                                        <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#1e3a8a' }}>
                                            {formData.currency} {outGst.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: '#60a5fa', marginTop: '4px' }}>
                                            {fInvoices.length > 0 ? `From ${fInvoices.length} invoices` : `From ${fCust.length} receipts`}
                                        </div>
                                    </div>
                                    <div className="summary-card" style={{ background: 'linear-gradient(135deg, #fff7ed 0%, #ffedd5 100%)', padding: '20px', borderRadius: '16px', border: '1px solid #fed7aa' }}>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#9a3412', textTransform: 'uppercase', marginBottom: '8px' }}>Input GST (Paid)</div>
                                        <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#7c2d12' }}>
                                            {formData.currency} {inGst.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: '#fb923c', marginTop: '4px' }}>From {fSupp.length} bills</div>
                                    </div>
                                    <div className="summary-card" style={{ background: `linear-gradient(135deg, ${netGst >= 0 ? '#f0fdf4 0%, #dcfce7 100%' : '#fef2f2 0%, #fee2e2 100%'})`, padding: '20px', borderRadius: '16px', border: `1px solid ${netGst >= 0 ? '#bbf7d0' : '#fecaca'}` }}>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: netGst >= 0 ? '#166534' : '#991b1b', textTransform: 'uppercase', marginBottom: '8px' }}>Net GST Position</div>
                                        <div style={{ fontSize: '1.75rem', fontWeight: 900, color: netGst >= 0 ? '#14532d' : '#7f1d1d' }}>
                                            {formData.currency} {netGst.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: netGst >= 0 ? '#4ade80' : '#f87171', marginTop: '4px' }}>{netGst >= 0 ? 'Payable to Govt' : 'Claimable Refund'}</div>
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '32px' }}>
                                    {/* Customer Payments (Incoming) */}
                                    <div id="section-customer-ledger">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}><CreditCard size={20} className="text-accent" /> Customer Ledger</h3>
                                        </div>
                                        <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                                                <thead style={{ background: '#f8fafc' }}>
                                                    <tr>
                                                        <th style={{ padding: '12px', textAlign: 'left' }}>Inv No</th>
                                                        <th style={{ padding: '12px', textAlign: 'left' }}>Date</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>GST</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>Total</th>
                                                        <th style={{ padding: '12px', textAlign: 'center' }}>Proof</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {ledgerItems.length === 0 ? (
                                                        <tr><td colSpan="6" style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No {paymentQuarter === 'All' ? '' : paymentQuarter} payments or invoices recorded.</td></tr>
                                                    ) : (
                                                        ledgerItems.map(item => (
                                                            <tr key={item.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                                                                <td style={{ padding: '12px', display: 'flex', alignItems: 'center', gap: '8px', minHeight: '44px' }}>
                                                                    <span>{item.invoice_no}</span>
                                                                    {item.isSuiteInvoice ? (
                                                                        <span style={{ 
                                                                            padding: '2px 6px', 
                                                                            borderRadius: '4px', 
                                                                            fontSize: '0.7rem', 
                                                                            fontWeight: 700, 
                                                                            background: '#eff6ff', 
                                                                            color: '#1e40af',
                                                                            border: '1px solid #bfdbfe'
                                                                        }}>
                                                                            Invoice
                                                                        </span>
                                                                    ) : (
                                                                        <span style={{ 
                                                                            padding: '2px 6px', 
                                                                            borderRadius: '4px', 
                                                                            fontSize: '0.7rem', 
                                                                            fontWeight: 700, 
                                                                            background: '#f0fdf4', 
                                                                            color: '#166534',
                                                                            border: '1px solid #bbf7d0'
                                                                        }}>
                                                                            Payment
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td style={{ padding: '12px' }}>{item.payment_date ? new Date(item.payment_date).toLocaleDateString() : '-'}</td>
                                                                <td style={{ padding: '12px', textAlign: 'right', color: '#64748b' }}>{item.gst_amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                <td style={{ padding: '12px', textAlign: 'right', fontWeight: 700 }}>{item.amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                <td style={{ padding: '12px', textAlign: 'center' }}>
                                                                    {item.isSuiteInvoice ? (
                                                                        <button 
                                                                            onClick={() => viewInvoicePDF(item.id)}
                                                                            style={{ color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center' }}
                                                                            title="Preview Suite Invoice PDF"
                                                                        >
                                                                            <Eye size={16} />
                                                                        </button>
                                                                    ) : item.proof_url ? (
                                                                        <a href={item.proof_url} target="_blank" rel="noreferrer" style={{ color: '#10b981', display: 'inline-flex', alignItems: 'center' }}><FileCheck size={16} /></a>
                                                                    ) : (
                                                                        <label style={{ cursor: 'pointer', color: '#94a3b8', display: 'inline-flex', alignItems: 'center' }}>
                                                                            <Upload size={16} />
                                                                            <input type="file" hidden onChange={(e) => handlePaymentProofUpload('customer', item.id, e.target.files[0])} />
                                                                        </label>
                                                                    )}
                                                                </td>
                                                                <td style={{ padding: '12px', textAlign: 'right' }}>
                                                                    {item.isSuiteInvoice ? (
                                                                        <span style={{ fontSize: '0.75rem', color: '#94a3b8', fontStyle: 'italic' }}>Managed in Suite</span>
                                                                    ) : (
                                                                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                                                            <button onClick={() => setPaymentModal({ isOpen: true, type: 'customer', data: item })} style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer' }}><FileText size={14} /></button>
                                                                            <button onClick={() => handleDeletePayment('customer', item.id)} style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer' }}><Trash2 size={14} /></button>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        ))
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>

                                    {/* Supplier Payments (Outgoing) */}
                                    <div id="section-supplier-ledger">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}><Users size={20} className="text-accent" /> Supplier Ledger</h3>
                                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                                <button 
                                                    type="button" 
                                                    onClick={() => setExpenseModal({ isOpen: true, data: null })}
                                                    style={{ 
                                                        background: '#fff1f2', 
                                                        color: '#e11d48', 
                                                        border: '1px solid #fecdd3', 
                                                        display: 'inline-flex', 
                                                        alignItems: 'center', 
                                                        gap: '5px', 
                                                        padding: '6px 12px', 
                                                        borderRadius: '8px', 
                                                        fontWeight: 700, 
                                                        fontSize: '0.8rem', 
                                                        cursor: 'pointer',
                                                        boxShadow: '0 1px 2px rgba(244,63,94,0.08)'
                                                    }}
                                                    title="Open Smart Invoice Uploader & Bill Entry"
                                                >
                                                    <Plus size={14} /> Add Supplier Bill
                                                </button>
                                                <button className="btn btn-sm btn-primary" onClick={addExpenseRow}>+ Add Row</button>
                                            </div>
                                        </div>
                                        <div className="table-container" style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                                                <thead style={{ background: '#f8fafc' }}>
                                                    <tr>
                                                        <th style={{ padding: '12px', textAlign: 'left' }}>Supplier / Inv No</th>
                                                        <th style={{ padding: '12px', textAlign: 'left' }}>Date</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>GST</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>Total</th>
                                                        <th style={{ padding: '12px', textAlign: 'center' }}>Proof</th>
                                                        <th style={{ padding: '12px', textAlign: 'right' }}>Actions</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {fSupp.length === 0 ? (
                                                        <tr><td colSpan="6" style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No {paymentQuarter === 'All' ? '' : paymentQuarter} records found.</td></tr>
                                                    ) : (
                                                        fSupp.map(p => (
                                                            <tr key={p.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                                                                <td style={{ padding: '12px' }}>
                                                                    <div style={{ fontWeight: 600 }}>{partners.find(part => part.id === p.supplier_id)?.name || 'Unknown'}</div>
                                                                    <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{p.invoice_no || '-'}</div>
                                                                </td>
                                                                <td style={{ padding: '12px' }}>{p.invoice_date ? new Date(p.invoice_date).toLocaleDateString() : '-'}</td>
                                                                <td style={{ padding: '12px', textAlign: 'right', color: '#64748b' }}>{p.gst_amount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                <td style={{ padding: '12px', textAlign: 'right', fontWeight: 700 }}>{p.grand_total?.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                <td style={{ padding: '12px', textAlign: 'center' }}>
                                                                    {p.bill_url ? (
                                                                        <a href={p.bill_url} target="_blank" rel="noreferrer" style={{ color: '#10b981' }}><FileCheck size={16} /></a>
                                                                    ) : (
                                                                        <label style={{ cursor: 'pointer', color: '#94a3b8' }}>
                                                                            <Upload size={16} />
                                                                            <input type="file" hidden onChange={(e) => handlePaymentProofUpload('supplier', p.id, e.target.files[0])} />
                                                                        </label>
                                                                    )}
                                                                </td>
                                                                <td style={{ padding: '12px', textAlign: 'right' }}>
                                                                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                                                        <button onClick={() => setExpenseModal({ isOpen: true, data: p })} style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer' }}><FileText size={14} /></button>
                                                                        <button onClick={() => handleDeleteExpenseById(p.id)} style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer' }}><Trash2 size={14} /></button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        ))
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </div>
                                </>
                            );
                        })()}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'other' && (
                    <div className="glass-panel other-info animate-fade-in">
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '28px', marginBottom: '24px' }}>
                            {/* Column 1: Customer PO Details */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: '#f8fafc', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                                <h4 style={{ margin: '0 0 8px 0', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 700 }}>
                                    <Package size={18} color="var(--accent)" /> Customer PO Details
                                </h4>
                                
                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}><Package size={14} /> Customer PO No</label>
                                    <input type="text" className="form-input" name="customer_po_no" value={formData.customer_po_no || ''} onChange={handleHeaderChange} placeholder="PO-12345 (Bridge to Job)" />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Customer PO Date</label>
                                    <input type="date" className="form-input" name="customer_po_date" value={formData.customer_po_date || ''} onChange={handleHeaderChange} />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>PO Value ({formData.currency})</label>
                                    <input 
                                        type="number" 
                                        step="0.01" 
                                        className="form-input" 
                                        name="delivery_verification.po_value" 
                                        value={formData.delivery_verification?.po_value || ''} 
                                        onChange={handleHeaderChange} 
                                        placeholder={formData.total_amount ? `Default: ${formData.total_amount}` : "PO Value amount..."} 
                                    />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Issued By (Customer Contact)</label>
                                    <select 
                                        className="form-input" 
                                        name="customer_po_by_id" 
                                        value={formData.customer_po_by_id || ''} 
                                        onChange={handleHeaderChange}
                                    >
                                        <option value="">-- Select Customer Contact --</option>
                                        {getCustomerContacts().map(c => (
                                            <option key={c.id} value={c.id}>{c.name} ({c.email || 'No email'})</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Description / Project Scope</label>
                                    <textarea 
                                        className="form-input" 
                                        name="delivery_verification.po_description" 
                                        value={formData.delivery_verification?.po_description || ''} 
                                        onChange={handleHeaderChange} 
                                        rows={3} 
                                        placeholder="Briefly describe the PO scope..." 
                                        style={{ resize: 'none', padding: '10px' }}
                                    />
                                </div>
                            </div>

                            {/* Column 2: Reference & Salesperson Details */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: '#f8fafc', padding: '20px', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                                <h4 style={{ margin: '0 0 8px 0', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 700 }}>
                                    <Info size={18} color="var(--accent)" /> Salesperson & References
                                </h4>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Internal Company Reference</label>
                                    <input type="text" className="form-input" name="customer_ref" value={formData.customer_ref || ''} onChange={handleHeaderChange} placeholder="Your internal tracking reference..." />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Salesperson Name</label>
                                    <input type="text" className="form-input" name="salesperson_name" value={formData.salesperson_name || ''} onChange={handleHeaderChange} placeholder="Your name" />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Salesperson Phone</label>
                                    <input type="text" className="form-input" name="salesperson_phone" value={formData.salesperson_phone || ''} onChange={handleHeaderChange} placeholder="+65 ..." />
                                </div>

                                <div className="form-item" style={{ margin: 0 }}>
                                    <label style={{ fontWeight: 600 }}>Salesperson Email</label>
                                    <input type="text" className="form-input" name="salesperson_email" value={formData.salesperson_email || ''} onChange={handleHeaderChange} placeholder="your@email.com" />
                                </div>
                            </div>
                        </div>

                        {formData.document_type === 'Payment Received' && (
                            <div className="form-item" style={{ marginBottom: '24px', padding: '20px', background: '#f0f9ff', borderRadius: '12px', border: '1px solid #bae6fd' }}>
                                <h4 style={{ margin: '0 0 16px 0', color: '#0369a1', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <CreditCard size={18} /> Payment Details
                                </h4>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                    <div className="form-item" style={{ margin: 0 }}>
                                        <label>Payment Mode</label>
                                        <select className="form-input" name="payment_method" value={formData.payment_method} onChange={handleHeaderChange}>
                                            <option value="Bank Transfer">Bank Transfer</option>
                                            <option value="PayNow">PayNow</option>
                                            <option value="Cheque">Cheque</option>
                                            <option value="Cash">Cash</option>
                                            <option value="Credit Card">Credit Card</option>
                                        </select>
                                    </div>
                                    <div className="form-item" style={{ margin: 0 }}>
                                        <label>Transaction / Cheque Ref</label>
                                        <input type="text" className="form-input" name="payment_ref" value={formData.payment_ref} onChange={handleHeaderChange} placeholder="e.g. TXN-123456" />
                                    </div>
                                    <div className="form-item" style={{ gridColumn: 'span 2', margin: 0 }}>
                                        <label>Link to Specific Invoice (1:1)</label>
                                        <select 
                                            className="form-input" 
                                            name="related_document_id" 
                                            value={formData.related_document_id || ''} 
                                            onChange={handleHeaderChange}
                                            style={{ border: formData.related_document_id ? '2px solid var(--accent)' : '1px solid var(--border-color)' }}
                                        >
                                            <option value="">-- Unallocated / General Payment --</option>
                                            {partnerInvoices.map(inv => (
                                                <option key={inv.id} value={inv.id}>
                                                    {inv.document_no} - {inv.subject} (SGD {inv.total_amount?.toLocaleString()})
                                                </option>
                                            ))}
                                        </select>
                                        {formData.related_document_id && (
                                            <div style={{ fontSize: '0.75rem', color: 'var(--accent)', marginTop: '4px', fontWeight: 600 }}>
                                                ✓ This payment will be precisely matched to {partnerInvoices.find(i => i.id === formData.related_document_id)?.document_no}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        
                        {/* Section 3: File Repository & PO Document Attachments */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '28px', borderTop: '1px solid #e2e8f0', paddingTop: '24px' }}>
                            {/* PO Direct Upload & View */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <label style={{ fontSize: '0.82rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0 }}>
                                    Customer Purchase Order Document
                                </label>
                                {formData.customer_po_attachment_url ? (
                                    <div style={{ display: 'flex', gap: '12px' }}>
                                        <a 
                                            href={formData.customer_po_attachment_url} 
                                            target="_blank" 
                                            rel="noreferrer"
                                            className="btn btn-secondary"
                                            style={{ 
                                                display: 'inline-flex', 
                                                alignItems: 'center', 
                                                gap: '8px', 
                                                padding: '10px 20px', 
                                                borderRadius: '10px', 
                                                textDecoration: 'none',
                                                fontWeight: 600,
                                                fontSize: '0.9rem',
                                                transition: 'all 0.2s',
                                                flex: 1,
                                                justifyContent: 'center'
                                            }}
                                        >
                                            <FileText size={18} /> View PO File
                                        </a>
                                        
                                        <button 
                                            type="button"
                                            className="btn btn-secondary"
                                            onClick={() => handleTriggerSmartUpload(handleUploadPODirect, '.pdf,image/*', null, 'recent')}
                                            style={{ borderRadius: '10px', padding: '10px 20px', fontSize: '0.9rem', flex: 1 }}
                                        >
                                            <RefreshCw size={18} style={{ marginRight: '8px' }} /> Update PO
                                        </button>
                                    </div>
                                ) : (
                                    <div 
                                        onClick={() => handleTriggerSmartUpload(handleUploadPODirect, '.pdf,image/*', null, 'recent')}
                                        style={{ 
                                            border: '2px dashed #cbd5e1', 
                                            borderRadius: '12px', 
                                            padding: '24px', 
                                            textAlign: 'center', 
                                            cursor: 'pointer',
                                            background: '#f8fafc',
                                            transition: 'all 0.2s'
                                        }}
                                        onMouseOver={(e) => e.currentTarget.style.borderColor = '#6366f1'}
                                        onMouseOut={(e) => e.currentTarget.style.borderColor = '#cbd5e1'}
                                    >
                                        <Upload size={32} color="#64748b" style={{ marginBottom: '12px', margin: '0 auto 12px' }} />
                                        <div style={{ fontWeight: 700, color: '#1e293b' }}>Upload Customer Purchase Order</div>
                                        <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>Syncs to GDrive Project Folder</div>
                                    </div>
                                )}
                            </div>

                            {/* General GDrive Attachments List */}
                            <div className="form-item" style={{ margin: 0 }}>
                                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '12px' }}>
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Paperclip size={16} className="text-accent" />
                                        <span>GDrive Folder Attachments</span>
                                    </span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                        {formData.drive_folder_id && (
                                            <a 
                                                href={`https://drive.google.com/drive/folders/${formData.drive_folder_id}`} 
                                                target="_blank" 
                                                rel="noreferrer" 
                                                style={{ color: '#16a34a', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontWeight: 600 }}
                                                className="hover:underline"
                                            >
                                                <Folder size={14} /> Open Folder
                                            </a>
                                        )}
                                        <button 
                                            type="button"
                                            style={{ cursor: 'pointer', background: 'transparent', border: 'none', color: 'var(--accent)', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px', margin: 0, padding: 0 }}
                                            onClick={() => handleTriggerSmartUpload(async (file) => {
                                                if (!file) return;
                                                
                                                try {
                                                    const token = await getStoredToken();
                                                    if (!token) {
                                                        alert('Please make sure you are logged into Google Drive via the Google Drive panel on the left side of the screen.');
                                                        return;
                                                    }
                                                    
                                                    let parentFolderId = formData.drive_folder_id;
                                                    if (!parentFolderId && formData.assigned_job_no) {
                                                        const { data: suiteDocs } = await supabase
                                                            .from('workflow_documents')
                                                            .select('drive_folder_id')
                                                            .eq('assigned_job_no', formData.assigned_job_no)
                                                            .not('drive_folder_id', 'is', null);
                                                        
                                                        const found = suiteDocs?.find(d => d.drive_folder_id);
                                                        if (found) {
                                                            parentFolderId = found.drive_folder_id;
                                                        }
                                                    }
                                                    
                                                    if (!parentFolderId) {
                                                        const confirmProvision = confirm("No Google Drive folder structure exists for this Job yet.\n\nWould you like to provision the folder structure now?");
                                                        if (!confirmProvision) return;
                                                        
                                                        const { getDocumentSettings } = await import('../../lib/store');
                                                        const settings = await getDocumentSettings(profile.company_id);
                                                        let celronRootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
                                                        if (!celronRootId) {
                                                            alert('Google Drive Root Folder ID not configured in Settings.');
                                                            return;
                                                        }
                                                        
                                                        if (celronRootId.includes('drive.google.com')) {
                                                            const match = celronRootId.match(/\/folders\/([a-zA-Z0-9_-]+)/) || celronRootId.match(/\/d\/([a-zA-Z0-9_-]+)/);
                                                            if (match) celronRootId = match[1];
                                                        }
                                                        
                                                        setAttachmentUploadProgress({ fileName: 'Creating Google Drive Project folders...', percent: 20 });
                                                        
                                                        const year = new Date(formData.issue_date || new Date()).getFullYear().toString();
                                                        const projName = getProjectFolderName();
                                                        
                                                        const newFolderId = await provisionFullProjectStructure(token, celronRootId, year, projName);
                                                        parentFolderId = newFolderId;
                                                        
                                                        setFormData(prev => ({ ...prev, drive_folder_id: newFolderId }));
                                                        await supabase
                                                            .from('workflow_documents')
                                                            .update({ drive_folder_id: newFolderId })
                                                            .eq('id', formData.id);
                                                    }
                                                    
                                                    const subfolderId = parentFolderId;
                                                    const newUrls = [...(formData.attachment_urls || [])];
                                                    
                                                    setAttachmentUploadProgress({ fileName: file.name, percent: 0 });
                                                    
                                                    let response;
                                                    if (file.isGoogleDrive) {
                                                        response = await copyFile(token, file.id, subfolderId);
                                                    } else {
                                                        response = await uploadFileToDrive(token, file, {
                                                            folderId: subfolderId,
                                                            title: file.name,
                                                            onProgress: (percent) => {
                                                                setAttachmentUploadProgress({ fileName: file.name, percent });
                                                            }
                                                        });
                                                    }
                                                    
                                                    if (response && response.id) {
                                                        const { makeFilePublic } = await import('../../lib/driveService');
                                                        await makeFilePublic(token, response.id);
                                                        
                                                        const webViewLink = `https://drive.google.com/file/d/${response.id}/view?usp=drivesdk&filename=${encodeURIComponent(file.name)}`;
                                                        newUrls.push(webViewLink);
                                                    }
                                                    
                                                    setAttachmentUploadProgress(null);
                                                    setFormData(prev => ({ ...prev, attachment_urls: newUrls }));
                                                    
                                                    const { error: saveErr } = await supabase
                                                        .from('workflow_documents')
                                                        .update({ attachment_urls: newUrls })
                                                        .eq('id', formData.id);
                                                        
                                                    if (saveErr) throw saveErr;
                                                    toast.success('Successfully added file to Google Drive!');
                                                } catch (err) {
                                                    console.error(err);
                                                    setAttachmentUploadProgress(null);
                                                    alert('Failed to add file: ' + err.message);
                                                }
                                            }, '*', null, 'recent')}
                                        >
                                            <Plus size={14} /> Upload File
                                        </button>
                                    </div>
                                </label>
                                
                                {attachmentUploadProgress && (
                                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '12px', borderRadius: '8px', marginBottom: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#166534', fontWeight: 600 }}>
                                            <span>Uploading: {attachmentUploadProgress.fileName}</span>
                                            <span>{attachmentUploadProgress.percent}%</span>
                                        </div>
                                        <div style={{ background: '#cbd5e1', height: '6px', borderRadius: '3px', overflow: 'hidden' }}>
                                            <div style={{ background: '#22c55e', height: '100%', width: `${attachmentUploadProgress.percent}%`, transition: 'width 0.15s ease-in-out' }}></div>
                                        </div>
                                    </div>
                                )}

                                <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px dashed #cbd5e1', minHeight: '120px', maxHeight: '200px', overflowY: 'auto' }}>
                                    {formData.attachment_urls?.length > 0 ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {formData.attachment_urls.map((url, idx) => {
                                                let fileName = 'Attachment';
                                                try {
                                                    const u = new URL(url);
                                                    const fn = u.searchParams.get('filename');
                                                    if (fn) fileName = decodeURIComponent(fn);
                                                    else fileName = url.split('/').pop();
                                                } catch (e) {
                                                    fileName = url.split('/').pop() || 'Attachment';
                                                }
                                                
                                                return (
                                                    <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff', padding: '8px 12px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                                                        <span style={{ fontSize: '0.85rem', color: '#334155', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%' }} title={fileName}>{fileName}</span>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                            <a href={url} target="_blank" rel="noreferrer" className="text-accent hover:underline" style={{ fontSize: '0.8rem', fontWeight: 600 }}>View</a>
                                                            <button 
                                                                type="button" 
                                                                style={{ fontSize: '0.8rem', fontWeight: 600, color: '#ef4444', border: 'none', background: 'none', cursor: 'pointer' }}
                                                                onClick={async () => {
                                                                    if (!confirm(`Are you sure you want to remove the attachment "${fileName}"?`)) return;
                                                                    const updatedUrls = formData.attachment_urls.filter((_, i) => i !== idx);
                                                                    setFormData(prev => ({ ...prev, attachment_urls: updatedUrls }));
                                                                    await supabase
                                                                        .from('workflow_documents')
                                                                        .update({ attachment_urls: updatedUrls })
                                                                        .eq('id', formData.id);
                                                                    toast.success('Attachment removed');
                                                                }}
                                                            >
                                                                Remove
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem', padding: '24px 0' }}>No attachments yet. Click 'Upload File' to add.</div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Quick Add Modal */}
            <Modal
                isOpen={modal.isOpen}
                onClose={() => setModal({ isOpen: false, type: null })}
                title={getModalTitle()}
                icon={getModalIcon()}
                size={(modal.type === 'partner_id' || modal.type === 'contact_id') ? 'xl' : 'md'}
            >
                {renderModalContent()}
            </Modal>

            {/* Job Conversion PO Modal */}
            {poModal.isOpen && (
                <div className="modal-backdrop" style={{ zIndex: 10000 }}>
                    <div className="modal-content" style={{ 
                        maxWidth: '560px', 
                        width: '95%', 
                        background: '#ffffff', 
                        borderRadius: '12px', 
                        padding: '24px', 
                        boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                        border: '1px solid #e5e7eb'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', color: '#1e3a8a', fontSize: '1.25rem', fontWeight: 700 }}>
                                <Package size={22} color="#1e3a8a" /> Convert Quotation to Job
                            </h3>
                            <button onClick={() => setPoModal({ isOpen: false })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af' }}>
                                <X size={24} />
                            </button>
                        </div>

                        <form onSubmit={(e) => {
                            e.preventDefault();
                            const formData = new FormData(e.target);
                                const poData = {
                                    po_no: formData.get('po_no'),
                                    po_date: formData.get('po_date'),
                                    po_value: formData.get('po_value'),
                                    po_description: formData.get('po_description'),
                                    contact_id: formData.get('contact_id')
                                };
                            const options = {
                                includeCertificates: formData.get('includeCertificates') === 'on',
                                includeServiceReport: formData.get('includeServiceReport') === 'on'
                            };
                            confirmJobConversion(poData, options);
                        }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '20px' }}>
                                <div className="form-item">
                                    <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>Customer PO No.</label>
                                    <input type="text" required className="form-input" name="po_no" defaultValue={formData.customer_po_no} placeholder="PO-12345" style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '0.95rem' }} />
                                </div>
                                <div className="form-item">
                                    <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>PO Date</label>
                                    <input type="date" required className="form-input" name="po_date" defaultValue={formData.customer_po_date || new Date().toISOString().split('T')[0]} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '0.95rem' }} />
                                </div>
                                <div className="form-item">
                                    <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>PO Value ({formData.currency})</label>
                                    <input type="number" step="0.01" required className="form-input" name="po_value" defaultValue={formData.total_amount} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '0.95rem' }} />
                                </div>
                                <div className="form-item">
                                    <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>PO Issued By</label>
                                    <select required className="form-input" name="contact_id" defaultValue={formData.contact_id} style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '0.95rem' }}>
                                        <option value="">-- Select Contact --</option>
                                        {(() => {
                                            const selectedPartner = partners.find(p => p.id === formData.partner_id);
                                            const selectedPartnerName = selectedPartner?.name;
                                            return contacts.filter(c => {
                                                if (c.partnerId === formData.partner_id) return true;
                                                if (selectedPartnerName) {
                                                    const contactPartner = partners.find(p => p.id === c.partnerId);
                                                    return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === selectedPartnerName.trim().toLowerCase();
                                                }
                                                return false;
                                            }).map(c => (
                                                <option key={c.id} value={c.id}>{c.name} {c.designation ? `(${c.designation})` : ''}</option>
                                            ));
                                        })()}
                                    </select>
                                </div>
                            </div>

                            <div className="form-item" style={{ marginBottom: '24px' }}>
                                <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>PO Description / Project Scope</label>
                                <textarea className="form-input" name="po_description" rows="2" placeholder="Briefly describe the PO scope..." style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '0.95rem', resize: 'none' }}></textarea>
                            </div>

                            <div className="form-item" style={{ marginBottom: '24px' }}>
                                <label style={{ display: 'block', fontSize: '0.9rem', color: '#374151', marginBottom: '6px', fontWeight: 500 }}>Upload Customer PO (File Repository)</label>
                                <div style={{ 
                                    border: '2px dashed #e5e7eb', 
                                    borderRadius: '12px', 
                                    padding: '16px', 
                                    textAlign: 'center',
                                    background: poFile ? '#f0fdf4' : '#fafafa',
                                    borderColor: poFile ? '#22c55e' : '#e5e7eb',
                                    transition: 'all 0.2s'
                                }}>
                                    <input 
                                        type="file" 
                                        id="po-upload-editor" 
                                        hidden 
                                        onChange={(e) => setPoFile(e.target.files[0])} 
                                    />
                                    <label htmlFor="po-upload-editor" style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                                        {poFile ? (
                                            <>
                                                <FileCheck size={24} color="#22c55e" />
                                                <span style={{ fontSize: '0.85rem', color: '#15803d', fontWeight: 600 }}>{poFile.name} selected</span>
                                                <button type="button" onClick={(e) => { e.preventDefault(); setPoFile(null); }} style={{ fontSize: '0.75rem', color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Remove</button>
                                            </>
                                        ) : (
                                            <>
                                                <Upload size={24} color="#6366f1" />
                                                <span style={{ fontSize: '0.85rem', color: '#4b5563' }}>Click to upload or drag and drop PO file</span>
                                                <span style={{ fontSize: '0.7rem', color: '#9ca3af' }}>PDF, DOCX or Images (Max 10MB)</span>
                                            </>
                                        )}
                                    </label>
                                </div>
                            </div>



                            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '32px' }}>
                                <button type="button" onClick={() => setPoModal({ isOpen: false })} style={{ 
                                    padding: '10px 24px', 
                                    borderRadius: '8px', 
                                    border: '1px solid #d1d5db', 
                                    background: '#ffffff', 
                                    color: '#374151', 
                                    fontSize: '0.95rem', 
                                    fontWeight: 500,
                                    cursor: 'pointer'
                                }}>Cancel</button>
                                <button type="submit" disabled={saving} style={{ 
                                    padding: '10px 24px', 
                                    borderRadius: '8px', 
                                    border: 'none', 
                                    background: '#5865f2', 
                                    color: '#ffffff', 
                                    fontSize: '0.95rem', 
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    minWidth: '200px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '8px',
                                    boxShadow: '0 4px 6px -1px rgba(88, 101, 242, 0.2)'
                                }}>
                                    {saving ? (
                                        <>
                                            <div className="animate-spin" style={{ width: '18px', height: '18px', border: '2px solid white', borderTopColor: 'transparent', borderRadius: '50%' }}></div> Generating...
                                        </>
                                    ) : 'Confirm & Generate Job'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Float to Suppliers Modal */}
            {showFloatModal && (
                <div className="modal-backdrop" style={{ zIndex: 10000 }}>
                    <div className="modal-content" style={{ maxWidth: '600px', width: '95%', background: '#fff', borderRadius: '16px', padding: '32px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                            <h3 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, color: '#1e293b' }}>Float Enquiry to Suppliers</h3>
                            <button onClick={() => setShowFloatModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8' }}>
                                <X size={24} />
                            </button>
                        </div>
                        <p style={{ color: '#64748b', marginBottom: '24px' }}>Select multiple suppliers to receive this enquiry. A separate RFQ document will be created for each.</p>
                        
                        <div style={{ maxHeight: '300px', overflowY: 'auto', marginBottom: '24px', border: '1px solid #e2e8f0', borderRadius: '12px' }}>
                            {partners.filter(p => p.types?.includes('Supplier') || p.category === 'Supplier').map(supplier => (
                                <label key={supplier.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 16px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', transition: 'background 0.2s' }} className="hover:bg-slate-50">
                                    <input 
                                        type="checkbox" 
                                        checked={selectedSuppliers.includes(supplier.id)}
                                        onChange={(e) => {
                                            if (e.target.checked) setSelectedSuppliers([...selectedSuppliers, supplier.id]);
                                            else setSelectedSuppliers(selectedSuppliers.filter(id => id !== supplier.id));
                                        }}
                                        style={{ width: '18px', height: '18px' }}
                                    />
                                    <span style={{ fontWeight: 600, color: '#1e293b' }}>{supplier.name}</span>
                                </label>
                            ))}
                        </div>

                        <div style={{ display: 'flex', gap: '12px' }}>
                            <button className="btn btn-secondary flex-1" onClick={() => setShowFloatModal(false)}>Cancel</button>
                            <button 
                                className="btn btn-primary flex-2" 
                                disabled={selectedSuppliers.length === 0 || saving}
                                onClick={async () => {
                                    // Save current doc first
                                    const saved = await handleSave();
                                    const activeId = saved?.id || currentIdRef.current;
                                    // Start floating process one-by-one
                                    handleNextFloat(0, selectedSuppliers, activeId);
                                }}
                            >
                                {saving ? 'Initializing...' : `Float to ${selectedSuppliers.length} Suppliers`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Email Preview Modal */}
            {emailPreview && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
                    <div style={{ background: '#fff', borderRadius: '12px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)', width: '100%', maxWidth: '850px', display: 'flex', flexDirection: 'column', maxHeight: '95vh', overflow: 'hidden' }}>

                        <div style={{ padding: '16px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
                            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Send size={20} color="#3b82f6" /> Email Preview
                            </h2>
                            <button onClick={() => setEmailPreview(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}>
                                <X size={24} />
                            </button>
                        </div>

                        <div style={{ padding: '24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>To</label>
                                    <div style={{ position: 'relative', display: 'flex', gap: '8px' }}>
                                        <input
                                            type="email"
                                            style={{ flex: 1, padding: '10px 14px', border: '1px solid #cbd5e1', borderRadius: '8px', outline: 'none', fontSize: '14px', boxSizing: 'border-box' }}
                                            value={emailPreview.to}
                                            onChange={(e) => setEmailPreview(prev => ({ ...prev, to: e.target.value }))}
                                        />
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Cc (Separate with semicolon)</label>
                                        <textarea
                                            rows="2"
                                            style={{ width: '100%', padding: '10px 14px', border: '1px solid #cbd5e1', borderRadius: '8px', outline: 'none', fontSize: '14px', boxSizing: 'border-box', resize: 'none' }}
                                            value={emailPreview.cc}
                                            onChange={(e) => setEmailPreview(prev => ({ ...prev, cc: e.target.value }))}
                                            placeholder="email1@example.com; email2@example.com"
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Bcc</label>
                                        <textarea
                                            rows="2"
                                            style={{ width: '100%', padding: '10px 14px', border: '1px solid #cbd5e1', borderRadius: '8px', outline: 'none', fontSize: '14px', boxSizing: 'border-box', resize: 'none' }}
                                            value={emailPreview.bcc}
                                            onChange={(e) => setEmailPreview(prev => ({ ...prev, bcc: e.target.value }))}
                                            placeholder="bcc1@example.com; bcc2@example.com"
                                        />
                                    </div>
                                </div>
                            </div>
                            {/* SEARCHABLE DUAL-COLUMN CONTACT SELECTOR */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', background: '#f8fafc', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginTop: '4px' }}>
                                    
                                    {/* Left Side: Customer Contacts */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <label style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                Company Contacts
                                            </label>
                                            <button 
                                                type="button"
                                                onClick={() => {
                                                    setModalContactType('customer');
                                                    setModalEditingContact(null);
                                                    setModalName('');
                                                    setModalEmail('');
                                                    setModalPost('');
                                                    setModalHandphone('');
                                                    setModalDepartment('');
                                                    setIsAddModalOpen(true);
                                                }}
                                                style={{ background: 'transparent', border: 'none', color: '#2563eb', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                                            >
                                                <Plus size={12} /> Add Contact
                                            </button>
                                        </div>

                                        <SearchableDropdown 
                                            placeholder="Search other company contacts..."
                                            searchVal={companySearch}
                                            setSearchVal={setCompanySearch}
                                            isOpen={showCompanyDropdown}
                                            setIsOpen={setShowCompanyDropdown}
                                            options={getCompanyDropdownOptions()}
                                            onSelect={(selected) => {
                                                setCustomVisibleContacts(prev => {
                                                    if (prev.find(x => x.email.toLowerCase() === selected.email.toLowerCase())) return prev;
                                                    return [...prev, selected];
                                                });
                                                toggleEmailInField('to', selected.email);
                                            }}
                                        />

                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '160px', overflowY: 'auto', paddingRight: '4px' }}>
                                            {getCustomerContacts().length === 0 ? (
                                                <div style={{ padding: '20px', textAlign: 'center', color: '#94a3b8', fontSize: '11px', border: '1px dashed #cbd5e1', borderRadius: '8px', background: '#fff' }}>
                                                    No company contacts selected. Click dropdown or "+ Add Contact" to append.
                                                </div>
                                            ) : (
                                                getCustomerContacts().map((contact, idx) => (
                                                    <ContactCard 
                                                        key={idx}
                                                        contact={contact}
                                                        emailPreview={emailPreview}
                                                        toggleEmailInField={toggleEmailInField}
                                                        onEdit={(c) => {
                                                            setModalContactType('customer');
                                                            setModalEditingContact(c);
                                                            setModalName(c.name || '');
                                                            setModalEmail(c.email || '');
                                                            setModalPost(c.post || '');
                                                            setModalHandphone(c.handphone || '');
                                                            setModalDepartment(c.department || '');
                                                            setIsAddModalOpen(true);
                                                        }}
                                                    />
                                                ))
                                            )}
                                        </div>
                                    </div>

                                    {/* Right Side: Our Office (Celron Contacts) */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderLeft: '1px solid #e2e8f0', paddingLeft: '20px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <label style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                Our Office Contacts
                                            </label>
                                            <button 
                                                type="button"
                                                onClick={() => {
                                                    setModalContactType('office');
                                                    setModalEditingContact(null);
                                                    setModalName('');
                                                    setModalEmail('');
                                                    setModalPost('');
                                                    setModalHandphone('');
                                                    setModalDepartment('');
                                                    setIsAddModalOpen(true);
                                                }}
                                                style={{ background: 'transparent', border: 'none', color: '#2563eb', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px' }}
                                            >
                                                <Plus size={12} /> Add Contact
                                            </button>
                                        </div>

                                        <SearchableDropdown 
                                            placeholder="Search office contacts..."
                                            searchVal={officeSearch}
                                            setSearchVal={setOfficeSearch}
                                            isOpen={showOfficeDropdown}
                                            setIsOpen={setShowOfficeDropdown}
                                            options={getOfficeDropdownOptions()}
                                            onSelect={(selected) => {
                                                setCustomOfficeContacts(prev => {
                                                    if (prev.find(x => x.email.toLowerCase() === selected.email.toLowerCase())) return prev;
                                                    return [...prev, selected];
                                                });
                                                toggleEmailInField('cc', selected.email);
                                            }}
                                        />

                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '160px', overflowY: 'auto', paddingRight: '4px' }}>
                                            {getOfficeContacts().map((contact, idx) => (
                                                <ContactCard 
                                                    key={idx}
                                                    contact={contact}
                                                    emailPreview={emailPreview}
                                                    toggleEmailInField={toggleEmailInField}
                                                    onEdit={(c) => {
                                                        setModalContactType('office');
                                                        setModalEditingContact(c);
                                                        setModalName(c.name || '');
                                                        setModalEmail(c.email || '');
                                                        setModalPost(c.post || '');
                                                        setModalHandphone(c.handphone || '');
                                                        setModalDepartment(c.department || '');
                                                        setIsAddModalOpen(true);
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    </div>

                                </div>     

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Subject</label>
                                <input
                                    type="text"
                                    style={{ width: '100%', padding: '10px 14px', border: '1px solid #cbd5e1', borderRadius: '8px', outline: 'none', fontSize: '14px', boxSizing: 'border-box' }}
                                    value={emailPreview.subject}
                                    onChange={(e) => setEmailPreview(prev => ({ ...prev, subject: e.target.value }))}
                                />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                                <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Message Body</label>
                                <textarea
                                    style={{ width: '100%', minHeight: '200px', padding: '14px', border: '1px solid #cbd5e1', borderRadius: '8px', outline: 'none', resize: 'vertical', fontFamily: 'monospace', fontSize: '13px', lineHeight: '1.5', boxSizing: 'border-box' }}
                                    value={emailPreview.body}
                                    onChange={(e) => setEmailPreview(prev => ({ ...prev, body: e.target.value }))}
                                />

                                {/* ATTACHMENTS MANAGER */}
                                <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px', background: '#fff', marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    
                                    {/* Header */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <Paperclip size={18} color="#3b82f6" />
                                            <span style={{ fontSize: '14px', fontWeight: 700, color: '#1e293b' }}>Attach Files</span>
                                            {loadingDriveFiles && (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#64748b' }}>
                                                    <Loader2 size={12} className="animate-spin" style={{ animation: 'spin 1s linear infinite' }} />
                                                    <span>Syncing with GDrive...</span>
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', gap: '6px' }}>
                                            {(formData.drive_folder_id || formData.gdrive_folder_id) && (
                                                <button
                                                    type="button"
                                                    onClick={() => window.open(`https://drive.google.com/drive/folders/${formData.drive_folder_id || formData.gdrive_folder_id}`, '_blank')}
                                                    style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}
                                                >
                                                    <FolderOpen size={12} />
                                                    Open Job Drive
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={fetchDriveAttachments}
                                                disabled={loadingDriveFiles}
                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}
                                            >
                                                <RefreshCw size={12} className={loadingDriveFiles ? 'animate-spin' : ''} style={{ animation: loadingDriveFiles ? 'spin 1s linear infinite' : 'none' }} />
                                                Refresh Drive
                                            </button>
                                        </div>
                                    </div>

                                    {/* Tabs */}
                                    <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', borderBottom: '1px solid #cbd5e1', paddingBottom: '1px' }}>
                                        {[
                                            { id: 'worksuite', name: 'Worksuite Docs', count: worksuiteFiles.length },
                                            { id: 'supportDocs', name: 'Support Docs', count: supportDocsFiles.length },
                                            { id: 'gallery', name: 'Photos', count: galleryFiles.length },
                                            { id: 'supplierBills', name: 'Supplier Bills', count: supplierBillsFiles.length }
                                        ].map(tab => {
                                            const isActive = activeAttachmentTab === tab.id;
                                            return (
                                                <button
                                                    key={tab.id}
                                                    type="button"
                                                    onClick={() => setActiveAttachmentTab(tab.id)}
                                                    style={{
                                                        padding: '8px 14px',
                                                        fontSize: '12px',
                                                        fontWeight: 600,
                                                        border: 'none',
                                                        background: isActive ? '#f1f5f9' : 'transparent',
                                                        color: isActive ? '#2563eb' : '#64748b',
                                                        borderBottom: isActive ? '2px solid #2563eb' : '2px solid transparent',
                                                        borderRadius: '6px 6px 0 0',
                                                        cursor: 'pointer',
                                                        transition: 'all 0.2s',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px',
                                                        whiteSpace: 'nowrap'
                                                    }}
                                                >
                                                    {tab.name}
                                                    <span style={{ fontSize: '10px', background: isActive ? '#dbeafe' : '#f1f5f9', color: isActive ? '#2563eb' : '#64748b', padding: '1px 6px', borderRadius: '10px' }}>
                                                        {tab.count}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* Tab Contents */}
                                    <div style={{ minHeight: '120px', maxHeight: '200px', overflowY: 'auto', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px' }}>
                                        {loadingDriveFiles ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100px', gap: '8px', color: '#64748b' }}>
                                                <Loader2 size={24} className="animate-spin" style={{ animation: 'spin 1s linear infinite' }} />
                                                <span style={{ fontSize: '12px' }}>Loading files from Google Drive...</span>
                                            </div>
                                        ) : (
                                            <>
                                                {/* Worksuite tab */}
                                                {activeAttachmentTab === 'worksuite' && (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                        {worksuiteFiles.length === 0 ? (
                                                            <div style={{ textAlign: 'center', padding: '24px', color: '#94a3b8', fontSize: '12px' }}>
                                                                No documents found in Google Drive 'Worksuite' folder.
                                                            </div>
                                                        ) : (
                                                            worksuiteFiles.map(file => {
                                                                const isAttached = emailPreview.attachments?.some(a => a.name === file.name);
                                                                return (
                                                                    <div key={file.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#fff', border: '1px solid #f1f5f9', borderRadius: '6px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                                                                            {getExplorerFileIcon(file.mimeType)}
                                                                            <span style={{ fontSize: '12px', fontWeight: 500, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                                                                            {file.size && <span style={{ fontSize: '10px', color: '#94a3b8' }}>({Math.round(parseInt(file.size) / 1024)} KB)</span>}
                                                                        </div>
                                                                        {isAttached ? (
                                                                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#10b981', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                                <FileCheck size={14} /> Attached
                                                                            </span>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => attachDriveFile(file)}
                                                                                disabled={saving}
                                                                                style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#2563eb', borderRadius: '4px', cursor: 'pointer' }}
                                                                            >
                                                                                + Attach
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                )}

                                                {/* SupportDocs tab */}
                                                {activeAttachmentTab === 'supportDocs' && (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                        {supportDocsFiles.length === 0 ? (
                                                            <div style={{ textAlign: 'center', padding: '24px', color: '#94a3b8', fontSize: '12px' }}>
                                                                No documents found in Google Drive 'SupportDocs' folder.
                                                            </div>
                                                        ) : (
                                                            supportDocsFiles.map(file => {
                                                                const isAttached = emailPreview.attachments?.some(a => a.name === file.name);
                                                                return (
                                                                    <div key={file.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#fff', border: '1px solid #f1f5f9', borderRadius: '6px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                                                                            {getExplorerFileIcon(file.mimeType)}
                                                                            <span style={{ fontSize: '12px', fontWeight: 500, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                                                                            {file.size && <span style={{ fontSize: '10px', color: '#94a3b8' }}>({Math.round(parseInt(file.size) / 1024)} KB)</span>}
                                                                        </div>
                                                                        {isAttached ? (
                                                                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#10b981', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                                <FileCheck size={14} /> Attached
                                                                            </span>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => attachDriveFile(file)}
                                                                                disabled={saving}
                                                                                style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#2563eb', borderRadius: '4px', cursor: 'pointer' }}
                                                                            >
                                                                                + Attach
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                )}

                                                {/* Photos & Gallery tab */}
                                                {activeAttachmentTab === 'gallery' && (
                                                    <div>
                                                        {galleryFiles.length === 0 ? (
                                                            <div style={{ textAlign: 'center', padding: '24px', color: '#94a3b8', fontSize: '12px' }}>
                                                                No photos found in Google Drive 'Photos & Gallery' folder.
                                                            </div>
                                                        ) : (
                                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: '8px' }}>
                                                                {galleryFiles.map(file => {
                                                                    const isAttached = emailPreview.attachments?.some(a => a.name === file.name);
                                                                    return (
                                                                        <div 
                                                                            key={file.id} 
                                                                            onClick={() => !isAttached && !saving && attachDriveFile(file)}
                                                                            style={{ 
                                                                                aspectRatio: '4/3', 
                                                                                borderRadius: '6px', 
                                                                                overflow: 'hidden', 
                                                                                position: 'relative', 
                                                                                cursor: isAttached || saving ? 'default' : 'pointer',
                                                                                border: isAttached ? '2px solid #10b981' : '1px solid #e2e8f0',
                                                                                opacity: isAttached ? 0.7 : 1,
                                                                                transition: 'all 0.2s'
                                                                            }}
                                                                            title={file.name}
                                                                        >
                                                                            <img src={file.thumbnailLink} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                                            {isAttached && (
                                                                                <div style={{ position: 'absolute', inset: 0, background: 'rgba(16,185,129,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                                                    <FileCheck size={18} color="#fff" />
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                                                                {/* Supplier Bills tab */}
                                                {activeAttachmentTab === 'supplierBills' && (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                        {supplierBillsFiles.length === 0 ? (
                                                            <div style={{ textAlign: 'center', padding: '24px', color: '#94a3b8', fontSize: '12px' }}>
                                                                No documents found in Google Drive 'SupplierBills&Expenses' folder.
                                                            </div>
                                                        ) : (
                                                            supplierBillsFiles.map(file => {
                                                                const isAttached = emailPreview.attachments?.some(a => a.name === file.name);
                                                                return (
                                                                    <div key={file.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: '#fff', border: '1px solid #f1f5f9', borderRadius: '6px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                                                                            {getExplorerFileIcon(file.mimeType)}
                                                                            <span style={{ fontSize: '12px', fontWeight: 500, color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                                                                            {file.size && <span style={{ fontSize: '10px', color: '#94a3b8' }}>({Math.round(parseInt(file.size) / 1024)} KB)</span>}
                                                                        </div>
                                                                        {isAttached ? (
                                                                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#10b981', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                                                <FileCheck size={14} /> Attached
                                                                            </span>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => attachDriveFile(file)}
                                                                                disabled={saving}
                                                                                style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#2563eb', borderRadius: '4px', cursor: 'pointer' }}
                                                                            >
                                                                                + Attach
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>

                                    <div style={{ marginTop: '12px' }}>
                                        <SmartAttachmentDropzone
                                            activeFolderId={
                                                activeAttachmentTab === 'worksuite' ? worksuiteFolderId :
                                                activeAttachmentTab === 'support' ? supportDocsFolderId :
                                                activeAttachmentTab === 'photos' ? galleryFolderId : supplierBillsFolderId
                                            }
                                            activeFolderName={
                                                activeAttachmentTab === 'worksuite' ? 'Worksuite' :
                                                activeAttachmentTab === 'support' ? 'SupportDocs' :
                                                activeAttachmentTab === 'photos' ? 'Photos & Gallery' : 'SupplierBills&Expenses'
                                            }
                                            onFileAdded={(file) => {
                                                if (file.isGoogleDrive) {
                                                    // For google drive, we download and attach it
                                                    attachDriveFile(file);
                                                } else {
                                                    // For local file, stage directly
                                                    setEmailPreview(prev => ({
                                                        ...prev,
                                                        attachments: [...(prev.attachments || []), file]
                                                    }));
                                                }
                                            }}
                                            isDriveConnected={!!getStoredToken()}
                                            onOpenAuth={() => connectGoogleAPI('job_' + id)}
                                        />
                                    </div>

                                    {/* Currently Attached Files List */}
                                    <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '12px' }}>
                                        {(() => {
                                            const totalBytes = (emailPreview.attachments || []).reduce((acc, f) => acc + (f.size || 0), 0);
                                            const isOver25MB = totalBytes > 25 * 1024 * 1024;
                                            const isCloudRouted = totalBytes > 2.2 * 1024 * 1024 && !isOver25MB;
                                            return (
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                                    <label style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                                        Currently Attached ({emailPreview.attachments?.length || 0})
                                                    </label>
                                                    <span style={{ fontSize: '11px', fontWeight: 600, color: isOver25MB ? '#e11d48' : (isCloudRouted ? '#0284c7' : '#64748b') }}>
                                                        Total: {Math.round(totalBytes / 1024)} KB {isCloudRouted ? '(Auto Cloud-Relay Active • Up to 25 MB)' : '/ 25 MB Max'}
                                                    </span>
                                                </div>
                                            );
                                        })()}
                                        {((emailPreview.attachments || []).reduce((acc, f) => acc + (f.size || 0), 0) > 25 * 1024 * 1024) && (
                                            <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '8px', padding: '8px 12px', fontSize: '12px', color: '#be123c', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <AlertCircle size={15} color="#e11d48" />
                                                <span>Attachments exceed the 25 MB email limit. Please remove large files or share via Google Drive link.</span>
                                            </div>
                                        )}
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>

                                            {/* Other attachments (GDrive, suite, local upload) */}
                                            {emailPreview.attachments?.map((file, idx) => (
                                                <div key={idx} style={{ background: '#f8fafc', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                                                        <Paperclip size={15} color="#64748b" />
                                                        <span style={{ fontSize: '12px', color: '#334155', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                                                        <span style={{ fontSize: '11px', color: '#94a3b8' }}>({Math.round(file.size / 1024)} KB)</span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => viewAttachedFile(file)}
                                                            style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#2563eb', cursor: 'pointer', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}
                                                            title="Open / Verify Document PDF"
                                                        >
                                                            <Eye size={14} /> Open / Verify PDF
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setEmailPreview(prev => ({ ...prev, attachments: prev.attachments.filter((_, i) => i !== idx) }))}
                                                            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center' }}
                                                            title="Remove attachment"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div style={{ padding: '16px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: '#f8fafc' }}>
                            <button
                                onClick={() => setEmailPreview(null)}
                                disabled={saving}
                                style={{ padding: '10px 20px', fontSize: '14px', fontWeight: 600, color: '#475569', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', opacity: saving ? 0.7 : 1 }}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={sendEmail}
                                disabled={saving}
                                style={{ padding: '10px 20px', fontSize: '14px', fontWeight: 600, color: '#fff', background: '#3b82f6', border: 'none', borderRadius: '8px', cursor: saving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: saving ? 0.7 : 1 }}
                            >
                                <Send size={16} /> {saving ? 'Sending...' : 'Send Email Now'}
                            </button>
                        </div>
                    </div>

                    {/* LIGHTWEIGHT CONTACT ADD/EDIT OVERLAY MODAL */}
                    {isAddModalOpen && (
                        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 10005, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(3px)' }}>
                            <div style={{ background: '#fff', borderRadius: '12px', width: '100%', maxWidth: '400px', padding: '20px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.15)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1e293b' }}>
                                        {modalEditingContact ? '✏️ Edit Contact' : `➕ Add ${modalContactType === 'office' ? 'Office' : 'Customer'} Contact`}
                                    </h3>
                                    <button type="button" onClick={() => { setIsAddModalOpen(false); setModalEditingContact(null); }} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center' }}>
                                        <X size={18} />
                                    </button>
                                </div>
                                <form onSubmit={handleSaveModalContact} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Full Name *</label>
                                        <input 
                                            type="text" 
                                            required
                                            placeholder="e.g. Sunil Salian"
                                            value={modalName}
                                            onChange={e => setModalName(e.target.value)}
                                            style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', outline: 'none' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Position</label>
                                        <input 
                                            type="text" 
                                            placeholder="e.g. Manager"
                                            value={modalPost}
                                            onChange={e => setModalPost(e.target.value)}
                                            style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', outline: 'none' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Email Address *</label>
                                        <input 
                                            type="email" 
                                            required
                                            placeholder="e.g. sunil@greatship.com"
                                            value={modalEmail}
                                            onChange={e => setModalEmail(e.target.value)}
                                            style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', outline: 'none' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Phone Number</label>
                                        <input 
                                            type="text" 
                                            placeholder="e.g. +65..."
                                            value={modalHandphone}
                                            onChange={e => setModalHandphone(e.target.value)}
                                            style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', outline: 'none' }}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>Department</label>
                                        <select 
                                            value={modalDepartment}
                                            onChange={e => setModalDepartment(e.target.value)}
                                            style={{ padding: '8px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px', outline: 'none', background: '#fff', color: '#1e293b' }}
                                        >
                                            <option value="">-- Select Department --</option>
                                            <option value="Accounts">Accounts</option>
                                            <option value="Purchasing">Purchasing</option>
                                            <option value="Logistics">Logistics</option>
                                            <option value="Technical">Technical</option>
                                            <option value="Sales">Sales</option>
                                            <option value="Management">Management</option>
                                            <option value="Operations">Operations</option>
                                            <option value="Finance">Finance</option>
                                            <option value="Safety">Safety</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                                        <button 
                                            type="button"
                                            onClick={() => { setIsAddModalOpen(false); setModalEditingContact(null); }}
                                            style={{ padding: '6px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff', color: '#475569', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                                        >
                                            Cancel
                                        </button>
                                        <button 
                                            type="submit"
                                            disabled={isSavingContactModal}
                                            style={{ padding: '6px 12px', border: 'none', borderRadius: '6px', background: '#3b82f6', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                                        >
                                            {isSavingContactModal ? 'Saving...' : 'Save Contact'}
                                        </button>
                                    </div>
                                </form>
                            </div>
                        </div>
                    )}
                </div>
            )}

            <SmartEnquiryParserModal 
                isOpen={showDocumentParserModal}
                onClose={() => setShowDocumentParserModal(false)}
                partners={partners}
                getFolderId={async () => {
                    const token = localStorage.getItem('google_access_token');
                    if (!token || !isTokenValid()) {
                        toast.error("Please connect Google Drive first.");
                        return null;
                    }
                    let fid = formData.drive_folder_id;
                    if (!fid) {
                        const rootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
                        if (rootId) {
                            const currentYear = new Date().getFullYear().toString();
                            const partnerName = partners.find(p => p.id === formData.partner_id)?.name || 'Unknown Partner';
                            const vesselName = vessels.find(v => v.id === formData.vessel_id)?.vessel_name || '';
                            const locationName = workLocations.find(l => l.id === formData.work_location_id)?.location_name || '';
                            const suffix = vesselName || locationName || '';
                            const folderTitle = suffix ? `${formData.document_no || 'Draft'} - ${partnerName} - ${suffix}` : `${formData.document_no || 'Draft'} - ${partnerName}`;
                            const cleanTitle = folderTitle.replace(/[/\\?%*:|"<>]/g, '-');
                            
                            fid = await provisionFullProjectStructure(token, rootId, currentYear, cleanTitle);
                            setFormData(prev => ({ ...prev, drive_folder_id: fid }));
                        }
                    }
                    if (fid) {
                        const { getOrCreateFolder } = await import('../../lib/driveService');
                        const mediaFolderId = await getOrCreateFolder(token, 'Photos & Gallery', fid);
                        return mediaFolderId;
                    }
                    return null;
                }}
                onApply={({ header, items: scannedItems, file: uploadedFile }) => {
                    // 1. Map header fields
                    const headerUpdates = {};
                    if (header.customer_id) headerUpdates.partner_id = header.customer_id;
                    if (header.customer_ref) headerUpdates.customer_ref = header.customer_ref;
                    if (header.due_date) headerUpdates.due_date = header.due_date;
                    if (header.subject) headerUpdates.subject = header.subject;
                    setFormData(prev => ({ ...prev, ...headerUpdates }));

                    // 2. Append parsed products (Zero data loss)
                    const newItems = [...lineItems];
                    scannedItems.forEach(item => {
                        if (!newItems.some(i => (i.description || '').toLowerCase() === (item.name || '').toLowerCase())) {
                            newItems.push({
                                id: Date.now() + Math.random(),
                                description: item.name,
                                details: item.specification,
                                quantity: item.quantity || 1,
                                uom: item.uom || 'UNIT(S)',
                                unit_price: 0,
                                amount: 0,
                                tax_enabled: true,
                                tax_rate: 9
                            });
                        }
                    });
                    setLineItems(newItems);

                    // 3. Queue file for Google Drive upload (if GDrive linked)
                    const token = localStorage.getItem('google_access_token');
                    if (token && uploadedFile) {
                        if (!isTokenValid()) {
                            toast.error("Google session expired. Parsed document copy could not be uploaded to Google Drive.");
                        } else {
                            try {
                            let folderId = formData.drive_folder_id;
                            if (!folderId) {
                                // Provision structure if not yet done
                                const rootId = settings?.gdrive_celron_root_id || settings?.google_drive_folder_id;
                                if (rootId) {
                                    const currentYear = new Date().getFullYear().toString();
                                    const partnerName = partners.find(p => p.id === header.customer_id)?.name || 'Unknown Partner';
                                    const vesselName = vessels.find(v => v.id === header.vessel_id)?.vessel_name || '';
                                    const locationName = workLocations.find(l => l.id === header.work_location_id)?.location_name || '';
                                    const suffix = vesselName || locationName || '';
                                    const folderTitle = suffix ? `${formData.document_no || 'Draft'} - ${partnerName} - ${suffix}` : `${formData.document_no || 'Draft'} - ${partnerName}`;
                                    const cleanTitle = folderTitle.replace(/[/\\?%*:|"<>]/g, '-');
                                    provisionFullProjectStructure(token, rootId, currentYear, cleanTitle).then(fid => {
                                        setFormData(prev => ({ ...prev, drive_folder_id: fid }));
                                        // Option B: upload directly to root folder
                                        const attFolder = fid;
                                        uploadFileToDrive(token, uploadedFile, { folderId: attFolder }).then(result => {
                                            if (result?.webViewLink) {
                                                const newUrls = [...(formData.attachment_urls || []), result.webViewLink];
                                                setFormData(prev => ({ ...prev, attachment_urls: newUrls }));
                                                toast.success("Enquiry document successfully archived in Google Drive!");
                                            }
                                        });
                                    });
                                }
                            } else {
                                // Option B: upload directly to root folder
                                const attFolder = folderId;
                                uploadFileToDrive(token, uploadedFile, { folderId: attFolder }).then(result => {
                                    if (result?.webViewLink) {
                                        const newUrls = [...(formData.attachment_urls || []), result.webViewLink];
                                        setFormData(prev => ({ ...prev, attachment_urls: newUrls }));
                                        toast.success("Enquiry document successfully archived in Google Drive!");
                                    }
                                });
                            }
                        } catch (e) {
                            console.error("Google Drive auto-archival failed:", e);
                        }
                    }
                }

                    toast.success(`Successfully loaded ${scannedItems.length} items and header fields! Click "Save" to persist changes.`);
                }}
            />

            {showDetailsModal && modalItemIndex !== null && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(15, 23, 42, 0.45)',
                    backdropFilter: 'blur(8px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 9999,
                    animation: 'fadeIn 0.2s ease-out'
                }}>
                    <div style={{
                        background: '#ffffff',
                        width: '90%',
                        maxWidth: '700px',
                        borderRadius: '24px',
                        padding: '32px',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '20px'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <Sparkles size={18} className="text-accent" />
                                    Technical Specifications
                                </h3>
                                <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#64748b', fontWeight: 500 }}>
                                    Line Item: <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{lineItems[modalItemIndex]?.description || 'Selected Line Item'}</span>
                                </p>
                            </div>
                            <button 
                                onClick={() => setShowDetailsModal(false)}
                                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', padding: '4px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                className="hover:bg-slate-100"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <textarea
                                value={modalItemDetails}
                                onChange={(e) => setModalItemDetails(e.target.value)}
                                rows={10}
                                style={{
                                    width: '100%',
                                    padding: '16px',
                                    borderRadius: '12px',
                                    border: '1px solid #cbd5e1',
                                    fontSize: '0.95rem',
                                    fontFamily: 'inherit',
                                    resize: 'vertical',
                                    background: '#f8fafc',
                                    color: '#1e293b',
                                    outline: 'none',
                                    transition: 'border-color 0.2s',
                                    lineHeight: '1.5'
                                }}
                                onFocus={(e) => e.target.style.borderColor = 'var(--accent)'}
                                onBlur={(e) => e.target.style.borderColor = '#cbd5e1'}
                                placeholder="Enter full specifications, model numbers, dimensions, scope of work, and other technical details..."
                                autoFocus
                            />
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748b' }}>
                                <span>💡 Pro-tip: Press Enter to add bullet points or start new lines.</span>
                                <span>{modalItemDetails.length} characters</span>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '8px' }}>
                            <button 
                                onClick={() => setShowDetailsModal(false)} 
                                className="btn btn-outline"
                                style={{ padding: '10px 20px', borderRadius: '10px' }}
                            >
                                Cancel
                            </button>
                            <button 
                                onClick={() => {
                                    updateLineItem(modalItemIndex, 'details', modalItemDetails);
                                    setShowDetailsModal(false);
                                    toast.success('Specifications updated successfully!');
                                }} 
                                className="btn btn-primary"
                                style={{ padding: '10px 20px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}
                            >
                                <CheckCircle size={16} /> Save Specifications
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <style dangerouslySetInnerHTML={{
                __html: `
                .workflow-editor-theme {
                    background: var(--bg-primary);
                    min-height: 100vh;
                    margin: -32px -40px;
                    padding: 0;
                    color: var(--text-primary);
                    font-family: 'Inter', sans-serif;
                }
            .editor-header {
                background: #ffffff;
                padding: 12px 36px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                border-bottom: 1px solid var(--border-color);
                position: sticky;
                top: 0;
                z-index: 100;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
            }
            .icon-btn {
                background: transparent;
            border: 1px solid var(--border-color);
            color: var(--text-secondary);
            padding: 8px;
            border-radius: 8px;
            cursor: pointer;
            display: flex;
            align-items: center;
                }
            .icon-btn:hover {
                background: #f1f5f9;
            color: var(--accent);
                }
            .hide-sm {
  display: inline-block;
}

@media (max-width: 1400px) {
  .hide-sm {
    display: none;
  }
}

.btn-vibrant {
                background: var(--accent);
            color: #fff;
            border: none;
            padding: 10px 24px;
            border-radius: 8px;
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
                }
            .btn-vibrant-secondary {
                background: #fff;
            color: var(--text-primary);
            border: 1px solid var(--border-color);
            padding: 10px 20px;
            border-radius: 8px;
            font-weight: 500;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
                }
            .btn-vibrant-secondary:hover {background: #f8fafc; }
            .status-container {
                background: var(--bg-secondary);
            margin: 20px 40px;
            border-radius: 12px;
            display: flex;
            padding: 4px;
            border: 1px solid var(--border-color);
                }
            .status-step {
                flex: 1;
            text-align: center;
            padding: 8px;
            font-size: 0.8rem;
            font-weight: 600;
            color: var(--text-secondary);
            position: relative;
                }
            .status-step.active {
                background: #f1f5f9;
            color: var(--accent);
            border-radius: 8px;
                }
            .status-step.confirmed {color: #10b981; }
            .editor-content {
                padding: 0 40px 100px 40px;
                }
            .header-panel {
                margin - bottom: 24px;
                }
            .input-grid {
                display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 40px;
                }
            .form-item {
                margin - bottom: 16px;
                }
            .form-item label {
                display: flex;
            align-items: center;
            gap: 8px;
            font-size: 0.8rem;
            color: var(--text-secondary);
            margin-bottom: 8px;
            font-weight: 600;
                }
            .tab-container {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                margin: 30px 0 20px 0;
                padding: 8px;
                background: #f8fafc;
                border-radius: 16px;
                border: 1px solid #e2e8f0;
            }
            .tab {
                padding: 10px 20px;
                background: #ffffff;
                border: 1px solid #e2e8f0;
                color: #64748b;
                font-weight: 700;
                font-size: 0.88rem;
                cursor: pointer;
                border-radius: 12px;
                display: inline-flex;
                align-items: center;
                gap: 8px;
                transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
            }
            
            /* Order Lines - Indigo */
            .tab.tab-items:hover {
                background: rgba(99, 102, 241, 0.05);
                color: #4f46e5;
                border-color: rgba(99, 102, 241, 0.25);
            }
            .tab.tab-items.active {
                background: #4f46e5;
                color: #ffffff;
                border-color: #4f46e5;
                box-shadow: 0 4px 12px rgba(99, 102, 241, 0.25);
            }
            
            /* PO & Ref Info - Amber */
            .tab.tab-other:hover {
                background: rgba(217, 119, 6, 0.05);
                color: #d97706;
                border-color: rgba(217, 119, 6, 0.25);
            }
            .tab.tab-other.active {
                background: #d97706;
                color: #ffffff;
                border-color: #d97706;
                box-shadow: 0 4px 12px rgba(217, 119, 6, 0.25);
            }
            
            /* Workflow Suite - Violet */
            .tab.tab-workflow:hover {
                background: rgba(124, 58, 237, 0.05);
                color: #7c3aed;
                border-color: rgba(124, 58, 237, 0.25);
            }
            .tab.tab-workflow.active {
                background: #7c3aed;
                color: #ffffff;
                border-color: #7c3aed;
                box-shadow: 0 4px 12px rgba(124, 58, 237, 0.25);
            }
            
            /* Project Costing - Blue */
            .tab.tab-costing:hover {
                background: rgba(37, 99, 235, 0.05);
                color: #2563eb;
                border-color: rgba(37, 99, 235, 0.25);
            }
            .tab.tab-costing.active {
                background: #2563eb;
                color: #ffffff;
                border-color: #2563eb;
                box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);
            }
            
            /* Payments & GST - Emerald */
            .tab.tab-payments:hover {
                background: rgba(5, 150, 105, 0.05);
                color: #059669;
                border-color: rgba(5, 150, 105, 0.25);
            }
            .tab.tab-payments.active {
                background: #059669;
                color: #ffffff;
                border-color: #059669;
                box-shadow: 0 4px 12px rgba(5, 150, 105, 0.25);
            }
            
            /* Photos & Media - Rose */
            .tab.tab-gallery:hover {
                background: rgba(225, 29, 72, 0.05);
                color: #e11d48;
                border-color: rgba(225, 29, 72, 0.25);
            }
            .tab.tab-gallery.active {
                background: #e11d48;
                color: #ffffff;
                border-color: #e11d48;
                box-shadow: 0 4px 12px rgba(225, 29, 72, 0.25);
            }
            
            /* Explorer - Cyan */
            .tab.tab-explorer:hover {
                background: rgba(8, 145, 178, 0.05);
                color: #0891b2;
                border-color: rgba(8, 145, 178, 0.25);
            }
            .tab.tab-explorer.active {
                background: #0891b2;
                color: #ffffff;
                border-color: #0891b2;
                box-shadow: 0 4px 12px rgba(8, 145, 178, 0.25);
            }
            .editor-table {
                width: 100%;
                border-collapse: collapse;
                background: #fff;
                border-radius: 8px;
                border: 1px solid var(--border-color);
            }
            .editor-table th {
                background: #f8fafc;
            padding: 12px;
            text-align: left;
            font-size: 0.75rem;
            color: var(--text-secondary);
            text-transform: uppercase;
            border-bottom: 1px solid var(--border-color);
                }
            .editor-table td {
                padding: 12px;
            border-bottom: 1px solid var(--border-color);
            vertical-align: top;
                }
            .table-input {
                width: 100%;
            background: transparent;
            border: none;
            border-bottom: 1px solid transparent;
            color: var(--text-primary);
            padding: 8px 4px;
            font-family: inherit;
            font-size: 0.95rem;
                }
            .table-input:focus {
                border - bottom - color: var(--accent);
            outline: none;
                }
            .table-textarea {
                width: 100%;
            background: transparent;
            border: none;
            color: var(--text-secondary);
            font-size: 0.85rem;
            resize: none;
            height: 20px;
            font-family: inherit;
                }
            .center {text - align: center; }
            .right {text - align: right; }
            .row-section {background: rgba(99, 102, 241, 0.05); }
            .row-section .table-input {font - weight: 700; color: var(--accent); }
            .row-note .table-input {font - style: italic; color: #64748b; }

            .table-actions {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 24px;
                margin-top: 24px;
                align-items: start;
            }
            .add-btn {
                background: transparent;
                border: none;
                color: var(--accent);
                font-weight: 600;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 6px;
                font-size: 0.9rem;
                padding: 8px 12px;
                border-radius: 6px;
            }
            .add-btn:hover { background: rgba(99, 102, 241, 0.05); }

            .summary-box {
                width: 100%;
                box-sizing: border-box;
                background: #fff;
                border-radius: 12px;
                padding: 20px;
                border: 1px solid var(--border-color);
            }
            .summary-row {
                display: flex;
            justify-content: space-between;
            margin-bottom: 8px;
            font-size: 0.95rem;
            color: var(--text-secondary);
                }
            .summary-total {
                display: flex;
            justify-content: space-between;
            margin-top: 16px;
            padding-top: 16px;
            border-top: 1px solid var(--border-color);
            font-size: 1.25rem;
            font-weight: 700;
            color: var(--text-primary);
                }
            .del-btn {
                background: transparent;
            border: none;
            color: #ef4444;
            cursor: pointer;
            padding: 8px;
            opacity: 0.5;
                }
            .del-btn:hover {opacity: 1; }

            .dropdown { position: relative; }
            .dropdown::after {
                content: '';
                position: absolute;
                top: 100%;
                left: 0;
                right: 0;
                height: 10px;
            }
            .dropdown-content {
                display: none;
                position: absolute;
                top: 100%;
                background: #fff;
                min-width: 220px;
                box-shadow: 0 10px 25px rgba(0,0,0,0.15);
                border-radius: 8px;
                z-index: 120;
                max-height: 420px;
                overflow-y: auto;
                border: 1px solid var(--border-color);
                margin-top: 4px;
            }
            .dropdown:hover .dropdown-content,
            .dropdown.open .dropdown-content { display: block; }
            .dropdown-content button {
                width: 100%;
                padding: 9px 14px;
                text-align: left;
                background: transparent;
                border: none;
                color: var(--text-primary);
                cursor: pointer;
                font-size: 0.85rem;
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .dropdown-content button:hover { background: #f8fafc; color: var(--accent); }
            `}} />
            {/* Hidden Print Content for PDF Generation */}
            <div style={{ position: 'fixed', left: 0, top: 0, zIndex: -9999, pointerEvents: 'none' }}>
                <div ref={printRef}>
                    <WorkflowDocumentLayout 
                        doc={{ 
                            ...formData, 
                            zero_total: isZeroTotal, 
                            is_zero_total: isZeroTotal,
                            delivery_verification: {
                                ...(formData.delivery_verification || {}),
                                zero_total: isZeroTotal,
                                is_zero_total: isZeroTotal
                            },
                            items: lineItems, 
                            partners: partners.find(p => p.id === formData.partner_id), 
                            contacts: contacts.find(c => c.id === formData.contact_id),
                            vessels: vessels.find(v => v.id === formData.vessel_id),
                            work_locations: workLocations.find(w => w.id === formData.work_location_id)
                        }} 
                        settings={settings}
                        logoBase64={logoBase64}
                        signatureBase64={signatureBase64}
                        paynowBase64={paynowBase64}
                    />
                </div>
            </div>
            <SmartUploadPanel 
                isOpen={smartUploadConfig.isOpen}
                onClose={() => setSmartUploadConfig(prev => ({ ...prev, isOpen: false }))}
                onSelect={smartUploadConfig.onSelect}
                documentType={smartUploadConfig.documentType}
                accept={smartUploadConfig.accept}
                activeFolderId={smartUploadConfig.activeFolderId}
                activeFolderName={smartUploadConfig.activeFolderName}
                initialTab={smartUploadConfig.initialTab}
            />

            <style dangerouslySetInnerHTML={{
                __html: `
                .workflow-editor-theme {
                    --bg-primary: #f8fafc;
                    --text-primary: #0f172a;
                    --text-secondary: #64748b;
                    --accent: #3b82f6;
                    --glass: rgba(255, 255, 255, 0.7);
                    font-family: 'Inter', sans-serif;
                    padding: 24px;
                    max-width: 1400px;
                    margin: 0 auto;
                }
                .modal-backdrop {
                    position: fixed;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background: rgba(0, 0, 0, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 2000;
                    backdrop-filter: blur(4px);
                }
                .modal-content {
                    background: white;
                    border-radius: 12px;
                    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
                    position: relative;
                }
                .btn-edit-inline {
                    position: absolute;
                    right: 32px;
                    top: 50%;
                    transform: translateY(-50%);
                    background: none;
                    border: none;
                    color: #6366f1;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    padding: 4px;
                    opacity: 0.7;
                    transition: all 0.2s;
                    z-index: 10;
                }
                .btn-edit-inline:hover {
                    opacity: 1;
                    transform: translateY(-50%) scale(1.1);
                }
                `
            }} />
            {/* Quick Action Floating Hub */}
            {!isNew && <FloatingControlHub jobId={id} />}

            {expenseModal.isOpen && (
                <Modal 
                    isOpen={expenseModal.isOpen} 
                    onClose={() => setExpenseModal({ isOpen: false, data: null })}
                    title={expenseModal.data ? 'Edit Project Expense' : 'Add Project Expense'}
                    icon={Calculator}
                    size="xl"
                >
                    <QuickExpenseAdd 
                        company_id={profile?.company_id}
                        job_id={id}
                        jobs={[{ 
                            id: id, 
                            document_no: formData.assigned_job_no || formData.document_no || originalJobNo,
                            customer_name: formData.customer_name || formData.partners?.name || '',
                            vessel_name: formData.vessel_name || formData.vessels?.vessel_name || formData.location_name || ''
                        }]}
                        partners={partners}
                        expense={expenseModal.data}
                        galleryFiles={galleryFiles}
                        onOpenQRModal={async () => {
                            const rootId = await ensureJobFolder();
                            const expenseFolderId = await getOrCreateFolder(getStoredToken(), 'Expenses & Bills', rootId);
                            setQrModal({ isOpen: true, folderId: expenseFolderId, folderName: 'Expenses & Bills' });
                        }}
                        onSuccess={(data) => {
                            if (expenseModal.data) {
                                setExpenses(prev => prev.map(e => e.id === data.id ? data : e));
                            } else {
                                setExpenses(prev => [...prev, data]);
                            }
                            setExpenseModal({ isOpen: false, data: null });
                        }}
                        onCancel={() => setExpenseModal({ isOpen: false, data: null })}
                        onUploadBill={async (file) => {
                            const token = getStoredToken();
                            const folderId = await ensureJobFolder();
                            // Option B: upload directly to root folder
                            const financeFolder = folderId;
                            const result = await uploadFileToDrive(token, file, { folderId: financeFolder });
                            return `https://drive.google.com/file/d/${result.id}/view`;
                        }}
                    />
                </Modal>
            )}

            {paymentModal.isOpen && (
                <div className="modal-backdrop">
                    <div className="modal-content" style={{ maxWidth: '500px', width: '90%', padding: '24px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                            <h3 style={{ margin: 0 }}>{paymentModal.data ? 'Edit' : 'Add'} {paymentModal.type === 'customer' ? 'Customer Payment' : 'Supplier Payment'}</h3>
                            <button onClick={() => setPaymentModal({ isOpen: false, type: null, data: null })} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
                        </div>
                        <form onSubmit={(e) => {
                            e.preventDefault();
                            const f = new FormData(e.target);
                            handleSavePayment(paymentModal.type, {
                                id: paymentModal.data?.id,
                                invoice_no: f.get('invoice_no'),
                                payment_date: f.get('payment_date'),
                                amount: f.get('amount'),
                                gst_amount: f.get('gst_amount'),
                                supplier_id: f.get('supplier_id'),
                                payment_term: f.get('payment_term'),
                                status: f.get('status')
                            });
                        }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                {paymentModal.type === 'supplier' && (
                                    <div className="form-item">
                                        <label>Supplier</label>
                                        <select name="supplier_id" defaultValue={paymentModal.data?.supplier_id} className="form-select" required>
                                            <option value="">-- Select Supplier --</option>
                                            {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                    </div>
                                )}
                                <div className="form-item">
                                    <label>Invoice No</label>
                                    <input type="text" name="invoice_no" defaultValue={paymentModal.data?.invoice_no} className="form-input" required />
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                    <div className="form-item">
                                        <label>Date</label>
                                        <input type="date" name="payment_date" defaultValue={paymentModal.data?.payment_date || new Date().toISOString().split('T')[0]} className="form-input" required />
                                    </div>
                                    <div className="form-item">
                                        <label>Status</label>
                                        <select name="status" defaultValue={paymentModal.data?.status || 'Open'} className="form-select">
                                            <option value="Open">Open</option>
                                            <option value="Closed">Closed</option>
                                        </select>
                                    </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                                    <div className="form-item">
                                        <label>Amount ({formData.currency})</label>
                                        <input type="number" step="0.01" name="amount" defaultValue={paymentModal.data?.amount} className="form-input" required />
                                    </div>
                                    <div className="form-item">
                                        <label>GST Amount</label>
                                        <input type="number" step="0.01" name="gst_amount" defaultValue={paymentModal.data?.gst_amount} className="form-input" required />
                                    </div>
                                </div>
                                {paymentModal.type === 'supplier' && (
                                    <div className="form-item">
                                        <label>Payment Terms</label>
                                        <input type="text" name="payment_term" defaultValue={paymentModal.data?.payment_term} className="form-input" placeholder="e.g. 30 Days" />
                                    </div>
                                )}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                                <button type="button" onClick={() => setPaymentModal({ isOpen: false, type: null, data: null })} className="btn btn-secondary">Cancel</button>
                                <button type="submit" className="btn btn-primary">Save Payment</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            <WhatsAppShareModal 
                isOpen={whatsappShareModal.isOpen}
                onClose={() => setWhatsappShareModal({ isOpen: false })}
                contacts={(() => {
                    const selectedPartner = partners.find(p => p.id === formData.partner_id);
                    const selectedPartnerName = selectedPartner?.name;
                    return contacts.filter(c => {
                        if (c.partnerId === formData.partner_id) return true;
                        if (selectedPartnerName) {
                            const contactPartner = partners.find(p => p.id === c.partnerId);
                            return contactPartner && contactPartner.name && contactPartner.name.trim().toLowerCase() === selectedPartnerName.trim().toLowerCase();
                        }
                        return false;
                    });
                })()}
                partner={partners.find(p => p.id === formData.partner_id)}
                documentData={formData}
                onShareFile={performWhatsAppShare}
            />
            <DeliveryOrderLabelModal 
                isOpen={doLabelModal.isOpen}
                onClose={() => setDoLabelModal({ isOpen: false, doc: null })}
                doc={doLabelModal.doc || { 
                    ...formData, 
                    items: lineItems, 
                    partners: partners.find(p => p.id === formData.partner_id), 
                    contacts: contacts.find(c => c.id === formData.contact_id), 
                    vessels: vessels.find(v => v.id === formData.vessel_id), 
                    work_locations: workLocations.find(w => w.id === formData.work_location_id) 
                }}
                settings={settings}
            />

            <GoogleCalendarReminderModal
                isOpen={calendarModal.isOpen}
                onClose={() => setCalendarModal(prev => ({ ...prev, isOpen: false }))}
                defaultTitle={calendarModal.title}
                defaultDate={calendarModal.date}
                defaultDescription={calendarModal.description}
                defaultLocation={calendarModal.location}
                jobNo={calendarModal.jobNo}
                activityType={calendarModal.activityType}
            />

            {/* Credit Note Invoice Picker Modal */}
            {creditNotePickerModal.isOpen && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '20px' }}>
                    <div style={{ background: '#ffffff', borderRadius: '18px', width: '100%', maxWidth: '580px', boxShadow: '0 20px 40px rgba(0,0,0,0.2)', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                        <div style={{ padding: '18px 24px', background: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%)', borderBottom: '1px solid #fecdd3', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#e11d48', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                                    <RotateCcw size={16} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#9f1239' }}>Select Invoice to Credit</h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#be123c' }}>Each Credit Note must be strictly linked to an existing Tax Invoice</p>
                                </div>
                            </div>
                            <button 
                                onClick={() => setCreditNotePickerModal({ isOpen: false, invoices: [], jobNo: '' })}
                                style={{ background: 'none', border: 'none', color: '#9f1239', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <div style={{ padding: '20px 24px', maxHeight: '380px', overflowY: 'auto' }}>
                            {creditNotePickerModal.invoices.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '30px 0', color: '#64748b' }}>
                                    <AlertCircle size={32} color="#f43f5e" style={{ margin: '0 auto 8px' }} />
                                    <div style={{ fontWeight: 700 }}>No Tax Invoices Found</div>
                                    <div style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: '4px' }}>Please create a Tax Invoice before generating a Credit Note.</div>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {creditNotePickerModal.invoices.map(inv => (
                                        <div 
                                            key={inv.id}
                                            onClick={() => {
                                                const jNo = inv.assigned_job_no || creditNotePickerModal.jobNo || '';
                                                setCreditNotePickerModal({ isOpen: false, invoices: [], jobNo: '' });
                                                navigate(`/workflows/editor/credit-note/new?assigned_job_no=${encodeURIComponent(jNo)}&source_id=${inv.id}`);
                                            }}
                                            style={{
                                                padding: '14px 16px',
                                                borderRadius: '12px',
                                                border: '1.5px solid #e2e8f0',
                                                background: '#f8fafc',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                transition: 'all 0.15s ease'
                                            }}
                                            onMouseOver={e => { e.currentTarget.style.borderColor = '#e11d48'; e.currentTarget.style.background = '#fff1f2'; }}
                                            onMouseOut={e => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.background = '#f8fafc'; }}
                                        >
                                            <div>
                                                <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>
                                                    {inv.document_no}
                                                    {inv.assigned_job_no && (
                                                        <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#047857', background: '#d1fae5', padding: '2px 8px', borderRadius: '6px', fontWeight: 700 }}>
                                                            {inv.assigned_job_no}
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '3px' }}>
                                                    {inv.partners?.name || 'Customer'} &bull; Date: {inv.issue_date || '-'}
                                                </div>
                                            </div>
                                            <div style={{ textAlign: 'right' }}>
                                                <div style={{ fontWeight: 800, color: '#b91c1c', fontSize: '0.95rem' }}>
                                                    {inv.currency || 'SGD'} {(parseFloat(inv.total_amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                </div>
                                                <div style={{ fontSize: '0.75rem', color: '#e11d48', fontWeight: 700, marginTop: '2px' }}>
                                                    Select Invoice &rarr;
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div style={{ padding: '14px 24px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end' }}>
                            <button 
                                type="button" 
                                onClick={() => setCreditNotePickerModal({ isOpen: false, invoices: [], jobNo: '' })}
                                className="btn btn-secondary"
                                style={{ padding: '8px 18px', fontSize: '0.85rem' }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {showPaymentModal && (
                <ReceivePaymentModal 
                    isOpen={showPaymentModal}
                    onClose={() => {
                        setShowPaymentModal(false);
                        setPaymentPrefill(null);
                        fetchPayments();
                    }}
                    prefillData={paymentPrefill}
                    companyId={profile.company_id}
                />
            )}

            {qrModal.isOpen && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justify: 'center', zIndex: 10000, padding: '20px' }}>
                    <div className="glass-panel animate-scale-up" style={{ background: '#fff', color: '#1e293b', maxWidth: '400px', width: '100%', padding: '32px', borderRadius: '24px', border: '1px solid #e2e8f0', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.15)', textAlign: 'center', position: 'relative' }}>
                        <button 
                            onClick={() => setQrModal({ isOpen: false, folderId: null, folderName: '' })}
                            style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
                            onMouseEnter={e => e.currentTarget.style.color = '#ef4444'}
                            onMouseLeave={e => e.currentTarget.style.color = '#94a3b8'}
                        >
                            <X size={24} />
                        </button>

                        <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: '#ecfdf5', color: '#10b981', display: 'flex', alignItems: 'center', justify: 'center', margin: '0 auto 16px' }}>
                            <Smartphone size={24} />
                        </div>

                        <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', marginBottom: '8px' }}>Mobile Upload Gateway</h3>
                        <p style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '24px', lineHeight: '1.4' }}>
                            Scan this QR code with your smartphone camera to upload files directly to your <strong>{qrModal.folderName}</strong> folder.
                        </p>

                        {!qrModal.folderId ? (
                            <div style={{ padding: '40px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                                <Loader2 size={36} className="animate-spin text-primary" />
                                <span style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 500 }}>Connecting Google Drive...</span>
                            </div>
                        ) : (
                            <div>
                                <div style={{ background: '#f8fafc', padding: '16px', borderRadius: '16px', border: '1px dashed #cbd5e1', display: 'inline-block', marginBottom: '24px' }}>
                                    <img 
                                        src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                                            `${window.location.origin}/upload-media?jobId=${id}&folderId=${qrModal.folderId}&token=${localStorage.getItem('google_access_token')}&jobName=${encodeURIComponent((formData.assigned_job_no || formData.document_no || 'Job') + ' - ' + qrModal.folderName)}`
                                        )}`}
                                        alt="Upload QR Code"
                                        style={{ width: '200px', height: '200px', display: 'block' }}
                                    />
                                </div>

                                <div style={{ fontSize: '0.8rem', color: '#94a3b8', background: '#f8fafc', padding: '10px 14px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
                                    <Info size={14} style={{ flexShrink: 0 }} />
                                    <span>Session active. QR code is valid for temporary uploading.</span>
                                </div>
                            </div>
                        )}

                        <button 
                            className="btn btn-primary" 
                            style={{ width: '100%', marginTop: '24px', padding: '12px', borderRadius: '12px', fontWeight: 700 }}
                            onClick={() => setQrModal({ isOpen: false, folderId: null, folderName: '' })}
                        >
                            Done
                        </button>
                    </div>
                </div>
            )}
            {/* Modal for User Approval to Clean Duplicate Documents */}
            {duplicateCleanupModal.isOpen && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '20px' }}>
                    <div style={{ background: '#ffffff', borderRadius: '20px', width: '100%', maxWidth: '620px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                        {/* Header */}
                        <div style={{ padding: '20px 24px', background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)', borderBottom: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                                    <Trash2 size={20} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#92400e' }}>
                                        Confirm Duplicate Document Cleanup
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#b45309' }}>
                                        Keep latest saved documents and delete previous duplicate copy(s)
                                    </p>
                                </div>
                            </div>
                            <button 
                                onClick={() => setDuplicateCleanupModal({ isOpen: false, groups: {} })}
                                style={{ background: 'none', border: 'none', color: '#92400e', cursor: 'pointer', padding: '4px' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Body */}
                        <div style={{ padding: '22px 24px', maxHeight: '420px', overflowY: 'auto' }}>
                            <p style={{ fontSize: '0.85rem', color: '#475569', marginBottom: '16px', lineHeight: '1.5' }}>
                                CelronHub detected duplicate documents within Job <strong>{formData.assigned_job_no || formData.document_no}</strong>. Review the documents below. Approving will <strong>keep the newest saved version</strong> and permanently delete the older duplicate(s) from the database:
                            </p>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                {Object.entries(duplicateCleanupModal.groups || {}).map(([docType, list]) => {
                                    const toKeep = list[0];
                                    const toDelete = list.slice(1);
                                    return (
                                        <div key={docType} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
                                            <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#1e293b', marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <span>{docType} ({list.length} versions found)</span>
                                            </div>

                                            {/* Keep */}
                                            {toKeep && (
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '8px 12px', borderRadius: '8px', marginBottom: '8px' }}>
                                                    <div>
                                                        <span style={{ fontWeight: 700, color: '#065f46', fontSize: '0.85rem' }}>{toKeep.document_no}</span>
                                                        <span style={{ fontSize: '0.75rem', color: '#047857', marginLeft: '8px' }}>
                                                            Updated: {toKeep.updated_at ? new Date(toKeep.updated_at).toLocaleString() : 'Recent'}
                                                        </span>
                                                    </div>
                                                    <span style={{ background: '#10b981', color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px' }}>
                                                        KEEP LATEST
                                                    </span>
                                                </div>
                                            )}

                                            {/* Delete */}
                                            {toDelete.map(doc => (
                                                <div key={doc.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 12px', borderRadius: '8px', marginTop: '6px' }}>
                                                    <div>
                                                        <span style={{ fontWeight: 700, color: '#991b1b', fontSize: '0.85rem' }}>{doc.document_no}</span>
                                                        <span style={{ fontSize: '0.75rem', color: '#b91c1c', marginLeft: '8px' }}>
                                                            Updated: {doc.updated_at ? new Date(doc.updated_at).toLocaleString() : 'Earlier'}
                                                        </span>
                                                    </div>
                                                    <span style={{ background: '#ef4444', color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px' }}>
                                                        WILL DELETE
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Footer */}
                        <div style={{ padding: '16px 24px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setDuplicateCleanupModal({ isOpen: false, groups: {} })}
                                disabled={cleaningDuplicates}
                                style={{ padding: '10px 18px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer' }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => handleCleanDuplicatesApproval(duplicateCleanupModal.groups)}
                                disabled={cleaningDuplicates}
                                style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'linear-gradient(135deg, #ef4444, #dc2626)', color: '#fff', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 6px rgba(220, 38, 38, 0.3)' }}
                            >
                                {cleaningDuplicates ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                                Approve & Delete Previous Copies
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

// Helper Component: SearchableDropdown for contacts
function SearchableDropdown({ placeholder, searchVal, setSearchVal, isOpen, setIsOpen, options, onSelect }) {
    return (
        <div style={{ position: 'relative', width: '100%', zIndex: isOpen ? 9999 : 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', position: 'relative' }}>
                <input 
                    type="text"
                    placeholder={placeholder}
                    value={searchVal}
                    onChange={(e) => { setSearchVal(e.target.value); setIsOpen(true); }}
                    onFocus={() => setIsOpen(true)}
                    style={{ 
                        width: '100%', 
                        padding: '8px 12px 8px 32px', 
                        border: '1px solid #cbd5e1', 
                        borderRadius: '8px', 
                        fontSize: '12px', 
                        outline: 'none', 
                        boxSizing: 'border-box',
                        transition: 'border-color 0.2s',
                        background: '#fff',
                        height: '34px'
                    }}
                />
                <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px' }} />
                {searchVal && (
                    <button 
                        type="button" 
                        onClick={() => setSearchVal('')}
                        style={{ position: 'absolute', right: '10px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center' }}
                    >
                        <X size={14} />
                    </button>
                )}
            </div>
            {isOpen && (
                <>
                    <div style={{ position: 'fixed', inset: 0, zIndex: 9000 }} onClick={() => setIsOpen(false)} />
                    <div style={{ 
                        position: 'absolute', 
                        top: 'calc(100% + 4px)', 
                        left: 0, 
                        right: 0, 
                        background: '#fff', 
                        border: '1px solid #cbd5e1', 
                        borderRadius: '8px', 
                        boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)', 
                        maxHeight: '160px', 
                        overflowY: 'auto', 
                        zIndex: 9500,
                        padding: '4px'
                    }}>
                        {options.length === 0 ? (
                            <div style={{ padding: '8px 12px', fontSize: '11px', color: '#64748b', textAlign: 'center' }}>
                                No matching contacts found
                            </div>
                        ) : (
                            options.map((opt, i) => (
                                <DropdownItem 
                                    key={i} 
                                    opt={opt} 
                                    onClick={() => { onSelect(opt); setIsOpen(false); setSearchVal(''); }}
                                />
                            ))
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

// Helper Component: SearchableDropdown Item
function DropdownItem({ opt, onClick }) {
    const [hover, setHover] = useState(false);
    return (
        <div 
            onClick={onClick}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{ 
                padding: '6px 10px', 
                fontSize: '11px', 
                borderRadius: '6px', 
                cursor: 'pointer',
                background: hover ? '#f1f5f9' : 'transparent',
                transition: 'background 0.2s',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px'
            }}
        >
            <div style={{ fontWeight: 600, color: '#1e293b' }}>{opt.name}</div>
            <div style={{ fontSize: '10px', color: '#64748b' }}>{opt.email}</div>
        </div>
    );
}

// Helper Component: Contact card representation
function ContactCard({ contact, emailPreview, toggleEmailInField, onEdit }) {
    const contactEmail = (contact.email || '').trim().toLowerCase();
    const isToActive = contactEmail ? emailPreview.to.split(';').map(e => e.trim().toLowerCase()).includes(contactEmail) : false;
    const isCcActive = contactEmail ? emailPreview.cc.split(';').map(e => e.trim().toLowerCase()).includes(contactEmail) : false;

    return (
        <div style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '8px',
            padding: '6px 10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
            minWidth: '220px'
        }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={contact.name}>
                    {contact.name}
                </span>
                <span style={{ fontSize: '10px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={contact.email || 'No email registered'}>
                    {contact.email || 'No email registered'}
                </span>
            </div>
            
            <div style={{ display: 'flex', gap: '5px', borderLeft: '1px solid #f1f5f9', paddingLeft: '8px', alignItems: 'center' }}>
                {contact.id && (
                    <button 
                        type="button"
                        onClick={() => onEdit(contact)}
                        title="Edit Contact"
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '3px', color: '#94a3b8', transition: 'color 0.2s' }}
                    >
                        <Edit2 size={12} />
                    </button>
                )}
                
                {contact.email && (
                    <>
                        <button 
                            type="button"
                            onClick={() => toggleEmailInField('to', contact.email)}
                            style={{ 
                                background: isToActive ? '#eef2ff' : '#f8fafc', 
                                color: isToActive ? '#4f46e5' : '#64748b', 
                                border: `1px solid ${isToActive ? '#c7d2fe' : '#e2e8f0'}`, 
                                borderRadius: '4px', 
                                padding: '2px 8px', 
                                fontSize: '10px', 
                                fontWeight: 800, 
                                cursor: 'pointer',
                                transition: 'all 0.15s ease-in-out'
                            }}
                        >
                            To
                        </button>
                        
                        <button 
                            type="button"
                            onClick={() => toggleEmailInField('cc', contact.email)}
                            style={{ 
                                background: isCcActive ? '#f0fdf4' : '#f8fafc', 
                                color: isCcActive ? '#16a34a' : '#64748b', 
                                border: `1px solid ${isCcActive ? '#bbf7d0' : '#e2e8f0'}`, 
                                borderRadius: '4px', 
                                padding: '2px 8px', 
                                fontSize: '10px', 
                                fontWeight: 800, 
                                cursor: 'pointer',
                                transition: 'all 0.15s ease-in-out'
                            }}
                        >
                            Cc
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
