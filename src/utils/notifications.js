import Swal from 'sweetalert2';
import { toast } from 'react-toastify';

/**
 * SweetAlert2 toggles `overflow:hidden` on <body> itself. When a confirm closes
 * in the same tick as the dialog beneath it, the two restores can race and the
 * page is left unscrollable. After every Swal closes, if none of OUR overlays
 * still holds the lock, make sure the body is scrollable again.
 */
const swalBase = {
  heightAuto: false,
  scrollbarPadding: false,
  didClose: () => {
    if (!document.querySelector('.sn-dialog')) document.body.style.overflow = '';
    document.body.classList.remove('swal2-shown', 'swal2-height-auto');
    document.documentElement.classList.remove('swal2-shown', 'swal2-height-auto');
  },
};

const toastOptions = {
  position: 'top-right',
  autoClose: 3500,
  hideProgressBar: false,
  closeOnClick: true,
  pauseOnHover: true,
  draggable: true,
};

const alert = (icon, title, text = '') => Swal.fire({
  ...swalBase,
  icon,
  title,
  text,
  confirmButtonText: 'OK',
  buttonsStyling: false,
  customClass: { confirmButton: 'btn btn-primary' },
});

export const notify = {
  success: (message, options = {}) => toast.success(message, { ...toastOptions, ...options }),
  error: (message, options = {}) => toast.error(message, { ...toastOptions, ...options }),
  info: (message, options = {}) => toast.info(message, { ...toastOptions, ...options }),
  warning: (message, options = {}) => toast.warning(message, { ...toastOptions, ...options }),
  successAlert: (title, text) => alert('success', title, text),
  errorAlert: (title, text) => alert('error', title, text),
  infoAlert: (title, text) => alert('info', title, text),
  warningAlert: (title, text) => alert('warning', title, text),
  confirm: ({ title = 'Are you sure?', text = '', confirmText = 'Yes', cancelText = 'Cancel' } = {}) => (
    Swal.fire({
      ...swalBase,
      icon: 'warning',
      title,
      text,
      showCancelButton: true,
      confirmButtonText: confirmText,
      cancelButtonText: cancelText,
      reverseButtons: true,
      buttonsStyling: false,
      customClass: {
        confirmButton: 'btn btn-danger ms-2',
        cancelButton: 'btn btn-outline-secondary',
      },
    }).then((result) => result.isConfirmed)
  ),
};

/**
 * The text a user should see for a failed call, in priority order:
 *   1. the API's own business reason (ApiError.serverMessage — already
 *      sanitised by apiFetch, e.g. "Same Diagnosis already exists.")
 *   2. an axios-style response message
 *   3. the error's own message (status-based copy from apiFetch)
 *   4. the caller's fallback
 */
export const getErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => (
  error?.serverMessage || error?.response?.data?.message || error?.message || fallback
);
