"""Viewing transforms in linear RGB. All device looks are explicit estimates."""
import cv2
import numpy as np

# Effective optical sigma in µm, unsharp fraction, black density, contrast,
# channel gains and saturation. Never substitute these for an ICC characterization.
DEVICES = {
    'Noritsu': (4.8, .34, 3.6, 1.045, (1.028,1.,.974), 1.06),
    'Frontier': (5.4, .40, 3.4, 1.10, (1.004,1.022,1.035), 1.12),
    'Coolscan': (3.7, .23, 3.9, 1.02, (1.,1.,1.012), 1.025),
    'V850': (7.3, .11, 3.2, .97, (1.018,1.,.984), .97),
    'Drum': (2.1, .05, 4.4, 1., (1.,1.,1.), 1.),
    'DSLR': (3.1, .19, 3.45, 1.018, (1.01,1.,1.022), 1.035)
}


def gaussian(image, sigma):
    if sigma < .16:
        return image
    return cv2.GaussianBlur(image, (0,0), min(96.,sigma), borderType=cv2.BORDER_REPLICATE)


def diffuse(image, amount, pitch):
    # Circularly symmetric two-lobe PSF, normalized to conserve flux.
    if not amount:
        return image
    soft = cv2.addWeighted(gaussian(image, 30/pitch), .7, gaussian(image, 115/pitch), .3, 0)
    return cv2.addWeighted(image, 1-.43*amount, soft, .43*amount, 0)


def view(image, settings, pitch):
    if settings.scanner != 'Neutral':
        spread, sharpen, dmax, gamma, gains, saturation = DEVICES[settings.scanner]
        a = gaussian(image, spread/pitch)
        low = gaussian(a, max(.6, 12/pitch))
        a = cv2.addWeighted(a,1+sharpen,low,-sharpen,0)
        y = np.array([.2126,.7152,.0722],np.float32)
        matrix = np.diag(np.asarray(gains,np.float32)) @ (
            saturation*np.eye(3,dtype=np.float32) + (1-saturation)*y)
        image = cv2.transform(a, matrix)
        np.maximum(image,0,out=image)
        if gamma != 1:
            np.power(image,gamma,out=image)
            image *= .18**(1-gamma)
        image += 10**(-dmax)
    if settings.calibration:
        from .advisor import apply_calibration
        image=apply_calibration(image,settings)
    if settings.hdr_gain:
        # Smoothly expand highlights above middle gray, preserving hue.
        image=image.copy()
        for i in range(0,len(image),128):
            block=image[i:i+128]
            y=block@np.float32([.2126,.7152,.0722])
            a=np.clip((y-.18)/.82,0,1)
            block*=np.exp2(settings.hdr_gain*a*a*(3-2*a))[...,None]
    return image
