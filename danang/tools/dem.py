import math, numpy as np
from PIL import Image
Z=13
def load(dir):
    xs=range(6556,6562); ys=range(3723,3728)
    big=np.zeros((len(ys)*256,len(xs)*256),np.float32)
    for i,x in enumerate(xs):
        for j,y in enumerate(ys):
            a=np.asarray(Image.open(f"{dir}/{x}_{y}.png").convert('RGB')).astype(np.float32)
            big[j*256:(j+1)*256,i*256:(i+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
    def sample(lat,lon):
        n=2**Z; px=((lon+180)/360*n-6556)*256; py=((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n-3723)*256
        x0=int(px); y0=int(py); fx=px-x0; fy=py-y0
        return (big[y0,x0]*(1-fx)*(1-fy)+big[y0,x0+1]*fx*(1-fy)+big[y0+1,x0]*(1-fx)*fy+big[y0+1,x0+1]*fx*fy)
    return sample
