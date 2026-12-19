"""Compute a second spectral projection for each color negative.

A positive photograph or silver emulsion has a different optical chain.
Do not fit the color-negative printer to these stocks.
"""
from dataclasses import replace
from scripts.bake_stocks import b, CATALOG, DYE, sources, bake_camera, spectral_basis, printer, np

DEST=b.DATA/"enlarger"


def main():
    lut,a=sources()
    DEST.mkdir(exist_ok=True)
    done=set()
    for st in CATALOG:
        if st.positive or st.mono or st.profile in done or st.key in ('night','chrome'):
            continue
        donor=next(f for f in CATALOG if f.key==st.source[6:]) if st.source.startswith("proxy:") else st
        if donor.source=="v1":
            trans=b.spectral(b.profile(donor.profile).film)
        else:
            _,base,basis,target,_=bake_camera(donor,getattr(lut,donor.source,None),a,[])
            base,y,curves,scale=spectral_basis(donor,basis,base,b.status_m(),target)
            def trans(chunk):
                return 10**-(base+chunk@y.T)
        with np.load(b.DATA/'profiles'/(st.profile+'.npz')) as original:
            white=trans(original['curves'][600])
        other=replace(st,native=4 if st.native in (0,1,2,3) else 2)
        project=printer(other,white)
        output=np.vstack([project(trans(chunk)) for chunk in np.array_split(DYE,12)])
        data=output.astype(np.float16)
        assert np.isfinite(data).all()
        np.savez_compressed(DEST/(st.profile+'.npz'),paper=data)
        print(st.key,data.shape,flush=True)
        done.add(st.profile)


if __name__=='__main__':main()
